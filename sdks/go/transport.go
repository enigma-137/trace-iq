package traceiq

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"math/rand"
	"net/http"
	"strconv"
	"strings"
	"time"
)

// maxRequestBytes keeps each request under the API's 1 MB JSON body limit, with
// room for the envelope. A variable so tests can lower it.
var maxRequestBytes = 900 << 10

const (
	maxBatchSize     = 500
	maxResponseBytes = 64 << 10
	// A server can ask for an arbitrarily long delay. Cap it so the worker cannot
	// be parked for hours and Shutdown cannot hang on a hostile Retry-After.
	maxRetryAfter = 30 * time.Second
)

type batchRequest struct {
	ProjectID string            `json:"projectId"`
	Batch     []json.RawMessage `json:"batch"`
}

type batchResponse struct {
	Accepted bool `json:"accepted"`
	Results  []struct {
		Accepted bool   `json:"accepted"`
		EventID  string `json:"eventId"`
		Error    string `json:"error"`
	} `json:"results"`
}

func (c *Client) sendBatch(ctx context.Context, batch []json.RawMessage) error {
	if len(batch) == 0 {
		return nil
	}
	var firstErr error
	for _, chunk := range splitBatch(batch, maxBatchSize, maxRequestBytes) {
		if err := ctx.Err(); err != nil {
			if firstErr == nil {
				firstErr = err
			}
			break
		}
		if err := c.sendChunk(ctx, chunk); err != nil && firstErr == nil {
			firstErr = err
		}
	}
	return firstErr
}

// splitBatch cuts a batch into requests of at most maxEvents events and about
// maxBytes of encoded events. A single event larger than maxBytes goes alone.
func splitBatch(batch []json.RawMessage, maxEvents, maxBytes int) [][]json.RawMessage {
	var chunks [][]json.RawMessage
	start, size := 0, 0
	for i, raw := range batch {
		n := len(raw) + 1 // the comma between events
		if i > start && (i-start >= maxEvents || size+n > maxBytes) {
			chunks = append(chunks, batch[start:i])
			start, size = i, 0
		}
		size += n
	}
	if start < len(batch) {
		chunks = append(chunks, batch[start:])
	}
	return chunks
}

func (c *Client) sendChunk(ctx context.Context, batch []json.RawMessage) error {
	body, err := json.Marshal(batchRequest{ProjectID: c.projectID, Batch: batch})
	if err != nil {
		return fmt.Errorf("traceiq: encode batch: %w", err)
	}

	attempts := c.config.maxRetries + 1
	for attempt := 1; attempt <= attempts; attempt++ {
		status, responseBody, retryAfter, err := c.post(ctx, body)
		if err != nil {
			if attempt == attempts {
				return fmt.Errorf("traceiq: send batch: %w", err)
			}
			if waitErr := c.wait(ctx, c.backoff(attempt)); waitErr != nil {
				return waitErr
			}
			continue
		}

		switch {
		case status >= 200 && status < 300:
			c.reportRejected(responseBody)
			return nil
		case status == http.StatusRequestEntityTooLarge:
			// The server's limit is lower than ours: send each half on its own
			// instead of dropping every event in the request.
			if len(batch) > 1 {
				half := len(batch) / 2
				firstErr := c.sendChunk(ctx, batch[:half])
				if err := c.sendChunk(ctx, batch[half:]); err != nil && firstErr == nil {
					firstErr = err
				}
				return firstErr
			}
			return fmt.Errorf("%w: event is larger than the API accepts (413)", ErrRejected)
		case status == http.StatusTooManyRequests || status >= 500:
			if attempt == attempts {
				return fmt.Errorf("traceiq: batch failed with %d: %s", status, responseSnippet(responseBody))
			}
			wait := c.backoff(attempt)
			if retryAfter > wait {
				wait = retryAfter
			}
			if waitErr := c.wait(ctx, wait); waitErr != nil {
				return waitErr
			}
		default:
			return fmt.Errorf("%w: %d: %s", ErrRejected, status, responseSnippet(responseBody))
		}
	}
	return nil
}

func (c *Client) post(ctx context.Context, body []byte) (int, []byte, time.Duration, error) {
	requestContext, cancel := context.WithTimeout(ctx, c.config.timeout)
	defer cancel()

	req, err := http.NewRequestWithContext(requestContext, http.MethodPost, c.config.endpoint+"/v1/events/batch", bytes.NewReader(body))
	if err != nil {
		return 0, nil, 0, err
	}
	req.Header.Set("content-type", "application/json")
	req.Header.Set("x-traceiq-write-key", c.writeKey)
	req.Header.Set("user-agent", "traceiq-go/"+Version)

	resp, err := c.httpClient.Do(req)
	if err != nil {
		return 0, nil, 0, err
	}
	defer resp.Body.Close()

	responseBody, readErr := io.ReadAll(io.LimitReader(resp.Body, maxResponseBytes))
	_, _ = io.Copy(io.Discard, resp.Body)
	if readErr != nil {
		return 0, nil, 0, readErr
	}
	return resp.StatusCode, responseBody, parseRetryAfter(resp.Header.Get("Retry-After")), nil
}

func (c *Client) reportRejected(body []byte) {
	if len(body) == 0 {
		return
	}
	var response batchResponse
	if err := json.Unmarshal(body, &response); err != nil {
		return
	}
	for index, result := range response.Results {
		if result.Accepted {
			continue
		}
		message := result.Error
		if message == "" {
			message = "event rejected"
		}
		c.reportError(fmt.Errorf("traceiq: event %d rejected: %s", index, message))
	}
}

func (c *Client) backoff(attempt int) time.Duration {
	if c.config.retryBackoff == nil {
		return defaultRetryBackoff(attempt)
	}
	return c.config.retryBackoff(attempt)
}

func defaultRetryBackoff(attempt int) time.Duration {
	if attempt < 1 {
		attempt = 1
	}
	base := time.Second
	for i := 1; i < attempt && base < 30*time.Second; i++ {
		base *= 2
	}
	if base > 30*time.Second {
		base = 30 * time.Second
	}
	return base + time.Duration(rand.Intn(250))*time.Millisecond
}

func (c *Client) wait(ctx context.Context, d time.Duration) error {
	if d <= 0 {
		select {
		case <-ctx.Done():
			return ctx.Err()
		default:
			return nil
		}
	}
	timer := time.NewTimer(d)
	defer timer.Stop()
	select {
	case <-timer.C:
		return nil
	case <-ctx.Done():
		return ctx.Err()
	}
}

func parseRetryAfter(value string) time.Duration {
	value = strings.TrimSpace(value)
	if value == "" {
		return 0
	}
	if seconds, err := strconv.Atoi(value); err == nil && seconds > 0 {
		wait := time.Duration(seconds) * time.Second
		if wait > maxRetryAfter {
			return maxRetryAfter
		}
		return wait
	}
	if when, err := http.ParseTime(value); err == nil {
		if wait := time.Until(when); wait > 0 {
			if wait > maxRetryAfter {
				return maxRetryAfter
			}
			return wait
		}
	}
	return 0
}

func responseSnippet(body []byte) string {
	text := strings.TrimSpace(string(body))
	if len(text) > 200 {
		return text[:200] + "..."
	}
	return text
}

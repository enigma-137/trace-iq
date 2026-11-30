package traceiq

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"
)

func setMaxRequestBytes(t *testing.T, n int) {
	t.Helper()
	previous := maxRequestBytes
	maxRequestBytes = n
	t.Cleanup(func() { maxRequestBytes = previous })
}

type errorRecorder struct {
	mu   sync.Mutex
	errs []error
}

func (r *errorRecorder) record(err error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.errs = append(r.errs, err)
}

func (r *errorRecorder) list() []error {
	r.mu.Lock()
	defer r.mu.Unlock()
	return append([]error(nil), r.errs...)
}

func TestSplitBatchBySizeAndCount(t *testing.T) {
	event := func(n int) json.RawMessage { return json.RawMessage(strings.Repeat("x", n)) }
	batch := []json.RawMessage{event(400), event(400), event(400), event(5000), event(10)}
	chunks := splitBatch(batch, 500, 1000)
	sizes := make([]int, len(chunks))
	for i, chunk := range chunks {
		sizes[i] = len(chunk)
	}
	// 400+400 fit, the third would pass 1000; the oversized event goes alone.
	if got, want := sizes, []int{2, 1, 1, 1}; !equalInts(got, want) {
		t.Fatalf("chunk sizes = %v, want %v", got, want)
	}
	if got := len(splitBatch(make([]json.RawMessage, 1200), 500, 1<<20)); got != 3 {
		t.Fatalf("count split = %d chunks, want 3", got)
	}
}

func equalInts(a, b []int) bool {
	if len(a) != len(b) {
		return false
	}
	for i := range a {
		if a[i] != b[i] {
			return false
		}
	}
	return true
}

func TestLargeBacklogIsSentInRequestsUnderTheSizeLimit(t *testing.T) {
	setMaxRequestBytes(t, 4<<10)
	var mu sync.Mutex
	var bodySizes []int
	delivered := 0
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		body, _ := io.ReadAll(r.Body)
		var payload batchPayload
		_ = json.Unmarshal(body, &payload)
		mu.Lock()
		bodySizes = append(bodySizes, len(body))
		delivered += len(payload.Batch)
		mu.Unlock()
		writeAccepted(w)
	}))
	defer server.Close()

	client := newTestClient(t, server.URL, WithFlushAt(1000))
	for i := 0; i < 40; i++ {
		if err := client.Capture(context.Background(), Event{Name: "big", Properties: map[string]any{"blob": strings.Repeat("y", 500)}}); err != nil {
			t.Fatal(err)
		}
	}
	if err := client.Flush(context.Background()); err != nil {
		t.Fatalf("Flush: %v", err)
	}
	mu.Lock()
	defer mu.Unlock()
	if delivered != 40 {
		t.Fatalf("delivered %d events, want 40", delivered)
	}
	if len(bodySizes) < 2 {
		t.Fatalf("expected several requests, got %d", len(bodySizes))
	}
	for _, size := range bodySizes {
		if size > 5<<10 {
			t.Fatalf("request body %d bytes is over the limit", size)
		}
	}
}

func TestRequestTooLargeIsSplitInsteadOfDropped(t *testing.T) {
	var delivered, tooLarge atomic.Int32
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		payload := readBatch(t, r)
		if len(payload.Batch) > 2 {
			tooLarge.Add(1)
			w.WriteHeader(http.StatusRequestEntityTooLarge)
			return
		}
		delivered.Add(int32(len(payload.Batch)))
		writeAccepted(w)
	}))
	defer server.Close()

	recorder := &errorRecorder{}
	client := newTestClient(t, server.URL, WithFlushAt(1000), WithOnError(recorder.record))
	for i := 0; i < 9; i++ {
		_ = client.Capture(context.Background(), Event{Name: "e"})
	}
	if err := client.Flush(context.Background()); err != nil {
		t.Fatalf("Flush: %v", err)
	}
	if delivered.Load() != 9 || tooLarge.Load() == 0 {
		t.Fatalf("delivered=%d tooLarge=%d, want all 9 delivered after splitting", delivered.Load(), tooLarge.Load())
	}
	if errs := recorder.list(); len(errs) != 0 {
		t.Fatalf("unexpected errors: %v", errs)
	}
}

func TestSingleEventTooLargeIsReported(t *testing.T) {
	var hits atomic.Int32
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		hits.Add(1)
		w.WriteHeader(http.StatusRequestEntityTooLarge)
	}))
	defer server.Close()

	client := newTestClient(t, server.URL)
	_ = client.Capture(context.Background(), Event{Name: "huge"})
	err := client.Flush(context.Background())
	if !errors.Is(err, ErrRejected) || hits.Load() != 1 {
		t.Fatalf("err=%v hits=%d, want ErrRejected after one request", err, hits.Load())
	}
}

func TestCancelledFlushIsReported(t *testing.T) {
	release := make(chan struct{})
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		select {
		case <-release:
		case <-r.Context().Done():
		}
		writeAccepted(w)
	}))
	defer server.Close()
	defer close(release)

	recorder := &errorRecorder{}
	client := newTestClient(t, server.URL, WithFlushAt(1000), WithOnError(recorder.record))
	for i := 0; i < 3; i++ {
		_ = client.Capture(context.Background(), Event{Name: "e"})
	}
	ctx, cancel := context.WithTimeout(context.Background(), 50*time.Millisecond)
	defer cancel()
	if err := client.Flush(ctx); err == nil {
		t.Fatal("expected Flush to fail when its context is cancelled")
	}
	deadline := time.Now().Add(2 * time.Second)
	for time.Now().Before(deadline) {
		for _, err := range recorder.list() {
			if strings.Contains(err.Error(), "flush cancelled before all 3 events were sent") {
				return
			}
		}
		time.Sleep(10 * time.Millisecond)
	}
	t.Fatalf("cancelled flush was not reported: %v", recorder.list())
}

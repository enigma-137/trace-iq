# Changelog

## 0.1.0

- Initial Go SDK.
- `Capture`, `Identify`, `CaptureError`, `Flush`, and `Shutdown`.
- Background batching, bounded queue, retries with backoff, and graceful shutdown.
- Go stack capture with TraceIQ frames removed.
- Requests stay under the API's size limit: batches are capped at about 900 KB, and a
  `413` response splits the batch instead of dropping it.
- A `Flush` cancelled by its context reports the events it could not send through
  `OnError`.

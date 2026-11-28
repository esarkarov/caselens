# platform/tracing

OpenTelemetry bootstrap. **Deferred**: Phase 1 installs no OpenTelemetry packages because nothing would emit or export spans yet, and a no-op bootstrap would be untested code. Request correlation in Phase 1 is provided by the `x-request-id` header and the `requestId` log field (see `platform/logging`).

When added: `@opentelemetry/api` in product code only; SDK and exporters wired here, started before `buildApp`, flushed from a shutdown hook.

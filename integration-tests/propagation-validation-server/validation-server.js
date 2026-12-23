const { W3CTraceContextPropagator } = require("@opentelemetry/core");
const { TracerProvider } = require("@opentelemetry/sdk-trace");
const { context, propagation, trace, ROOT_CONTEXT } = require("@opentelemetry/api");
const {
  AsyncLocalStorageContextManager,
} = require("@opentelemetry/context-async-hooks");
const bodyParser = require("body-parser");

// set global propagator
propagation.setGlobalPropagator(new W3CTraceContextPropagator());

// set global context manager
context.setGlobalContextManager(new AsyncLocalStorageContextManager());

// set global tracer provider
trace.setGlobalTracerProvider(new TracerProvider());

// Get a tracer
const tracer = trace.getTracer("w3c-tests");

// --- Simple Express app setup
const express = require("express");
const port = 5000;
const app = express();

app.use(bodyParser.json());

// The W3C test harness calls back to its local test server.
const CALLBACK_ORIGIN = "http://127.0.0.1:7777";

// Mount our demo route
app.post("/verify-tracecontext", (req, res) => {
  context.with(propagation.extract(ROOT_CONTEXT, req.headers), () => {
    Promise.all(
      req.body.map((action) => {
        const callback = new URL(action.url);
        if (callback.origin !== CALLBACK_ORIGIN) {
          throw new Error("Unsupported W3C harness callback origin");
        }
        const span = tracer.startSpan("propagate-w3c");
        let promise;
        context.with(trace.setSpan(context.active(), span), () => {
          const headers = {};
          propagation.inject(context.active(), headers);
          const suite = encodeURIComponent(callback.pathname.slice(1));
          promise = fetch(`${CALLBACK_ORIGIN}/${suite}`, {
            method: "POST",
            headers: { ...headers, "content-type": "application/json" },
            body: JSON.stringify([...action.arguments]),
            redirect: "error",
            signal: AbortSignal.timeout(10),
          })
            .then((response) => {
              if (!response.ok) {
                throw new Error(`callback failed with status ${response.status}`);
              }
              return response.arrayBuffer();
            })
            .finally(() => {
              span.end();
            });
        });
        return promise;
      })
    )
    .then(() => res.send("hello"))
    .catch((err) => res.status(500).send(String(err)));
  });
});

// Start the server
app.listen(port, () =>
  console.log(`W3c test server listening on port ${port}!`)
);

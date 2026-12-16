---
title: Low-level transport
sidebar_position: 8
---

Most applications should use [`Simulator`](simulator.md) and [`Robot`](robots.md). The public low-level API is useful for a new request type, protocol tests, or forwarding raw replies. It lives in `flightforge.transport` and `flightforge.messages`; `Connection` is also re-exported as `flightforge.Connection`.

## Connection

```python
from flightforge import Connection

connection = Connection(address="127.0.0.1", port=None, timeout=10.0)
connection.connect(attempts=10, retry_delay=0.5)
# ... call operations ...
connection.close()
```

| Constructor argument / attribute | Meaning |
|---|---|
| `address` | Simulator host, default `127.0.0.1`. |
| `port` | TCP port. `None` uses `FLIGHTFORGE_PORT`, else 8600. |
| `timeout` | Default receive timeout in seconds, converted to `float`. `call` can override it per request. |
| `connected` | Whether a socket is currently open. It does not verify that the remote application is still healthy. |
| `connect(attempts=1, retry_delay=0.5)` | Tries at least once, returns `self` on success, and raises `FlightForgeConnectionError` after the attempts fail. Returns immediately if already connected. |
| `close()` | Closes the socket and resets the partial-frame reader. A later call reconnects. |

Calls on one connection are serialised by a lock. A request has a sequence number; replies belonging to an earlier request that timed out are discarded. A receive timeout preserves partially read bytes so the next call stays aligned to the frame stream.

## Calling a request

```python
reply = connection.call(body_type, build_body=None,
                        robot_id=None, sensor_id=None, timeout=None)
```

- `body_type` is a generated `RequestBody` enum value.
- `build_body(builder)` is an optional callback returning the FlatBuffers offset of an already constructed union member. Return `None` for an empty request body.
- `robot_id` and `sensor_id` are optional addressing fields, as in the [protocol](../../api/protocol.md).
- `timeout=None` uses `connection.timeout`.

`call()` waits for the matching reply, raises `FlightForgeError` when its `ok` field is false or a timeout/protocol error occurs, and otherwise returns a `Reply` synchronously. It is not an asynchronous or fire-and-forget method.

`call_raw(frame, expect_seq, timeout=None)` sends an already finished FlatBuffers request body (without the 8-byte frame header), waits for `expect_seq`, and performs no `ok` check. It is intended for malformed-input and protocol tests. Most code should not need it.

## Reply lifetime and body access

| Member | Meaning |
|---|---|
| `reply.frame` | The `bytearray` owning the received FlatBuffer. Keep it alive while using views into the reply. |
| `reply.response` | The generated `Response` table rooted in `frame`. |
| `reply.body(table_class)` | Reads the union body as `table_class`, or raises `FlightForgeError` if the response has another body type. |

`Reply.frame` is what keeps the generated table and zero-copy array views valid. `Connection.call()` returns the `Reply` itself, so normal local-variable ownership is sufficient.

The underlying framing helpers `encode_frame_header(length, flags=0)` and `finish_request(builder, seq, body_type, body, robot_id=None, sensor_id=None)` are available from `flightforge.transport` for protocol tooling. `finish_request` returns the FlatBuffers bytes, not the 8-byte transport header.

## Messages and package versions

`flightforge.message(type_name, **fields)` builds a generated object-API table by its schema name. `Message` supports:

- `m.field`, `m.field = value`, `m["field"]`, and `m["field"] = value`;
- `"field" in m` to test that the generated table has a field;
- `fields()`, `update(**fields)`, `to_dict()`, `type_name`, and `dir(m)`.

A `dict` assigned to a nested message updates its fields; it does not replace the nested table. See [Robots: sensor configs](robots.md#sensor-configs).

`flightforge.__version__` is the Python package version (`"1.0.0"` currently). `Simulator.api_version` is the simulator's separately maintained wire version, currently 1.10. `EventBatch.unpack(xyp, t_us, base_stamp, stamp, dropped, width, height)` constructs an unpacked event batch from its packed representation; see [Reading sensors](sensors.md#event-camera).

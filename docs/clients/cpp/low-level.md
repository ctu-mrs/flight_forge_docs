---
title: Low-level transport and conversion
sidebar_position: 7
---

`SimulatorClient` and `RobotClient` cover the maintained high-level API. `connection.h` exposes the framed transport beneath them, and `wire_convert.h` provides the plain-type conversions and bulk-copy helpers. Everything is in namespace `flightforge`; the high-level [result types](data-types.md#results) apply to this layer too.

## Replies and frame headers

```cpp
struct Reply : Status {
  std::vector<uint8_t> frame;
  const wire::Response* response;

  template <typename T> const T* body() const;
};
```

`Reply::frame` owns the received bytes. `response` points into them, and `body<T>()` returns the body as `T` or `nullptr` when it is absent or of another type. Keep the `Reply` alive while using those pointers.

`kFrameHeaderBytes` is 8. `EncodeFrameHeader(length, out)` writes a little-endian `uint32` length, zero flags and three reserved zero bytes. `DecodeFrameLength(in)` reads the length. These helpers cover the header only, not the FlatBuffers request body. See [Protocol](../../api/protocol.md).

## Connection

```cpp
Connection(std::string address = "127.0.0.1", uint16_t port = Connection::kDefaultPort);
~Connection();

bool Connect(int attempts = 1, std::chrono::milliseconds retry_delay = std::chrono::milliseconds(500));
void Disconnect();
bool Connected() const;
const std::string& Address() const;
uint16_t Port() const;
void SetReceiveTimeout(std::chrono::milliseconds timeout);
std::chrono::milliseconds ReceiveTimeout() const;
```

`Connect` retries with the requested delay. A later call reconnects after disconnection or failure. Calls on one `Connection` take turns under a mutex, and replies are matched by sequence number; late replies to timed-out requests are skipped. A timeout preserves partially received bytes so the stream remains frame-aligned. The class is not copyable; share it with `std::shared_ptr` when clients should use the same socket.

### Sending requests

```cpp
template <typename T>
Reply Call(flatbuffers::FlatBufferBuilder& builder,
           flatbuffers::Offset<T> body,
           std::optional<int32_t> robot_id = std::nullopt,
           std::optional<int32_t> sensor_id = std::nullopt,
           std::optional<std::chrono::milliseconds> timeout = std::nullopt);

Reply Send(flatbuffers::FlatBufferBuilder& builder,
           wire::RequestBody type, flatbuffers::Offset<void> body,
           std::optional<int32_t> robot_id,
           std::optional<int32_t> sensor_id,
           std::optional<std::chrono::milliseconds> timeout);

Reply SendRaw(const uint8_t* data, size_t size, uint32_t expect_seq,
              std::optional<std::chrono::milliseconds> timeout = std::nullopt);
```

`Call<T>` wraps `Send`, deriving `RequestBody` from `T`. Both finish the `Request`, send it and wait for its reply. `SendRaw` sends an already finished FlatBuffers frame body with the supplied expected sequence number, for low-level protocol tests. `timeout = std::nullopt` uses `ReceiveTimeout()` (10 seconds by default).

A `Reply` is also a `Status`: inspect `reply.ok` and `reply.error` before reading `response` or `body<T>()`. Transport errors are returned, not thrown.

## Plain-type conversion and bulk copying

`wire_convert.h` provides:

| Helper | Purpose |
|---|---|
| `CopyScalars(out, in)` | Resizes a `std::vector` and copies a FlatBuffers scalar vector with one `memcpy` on little-endian hosts. Element sizes must match; a null input produces an empty vector. |
| `ToWire(Vec3)`, `FromWire(wire::Vec3)` | Convert positions or vectors between the plain and generated struct forms. Units and frame are unchanged. |
| `ToWire(Quat)`, `FromWire(wire::Quat)` | Convert quaternions in `(x, y, z, w)` order. |
| `ToWire(Pose)`, `FromWire(wire::Pose)` | Convert position and orientation together. |
| `BuildState(builder, RobotState)` | Builds a wire `RobotState`, including its optional base and velocity fields and joint arrays. |
| `ReadState(const wire::RobotState*)` | Reads a wire state into the plain type; a null pointer produces the default state. |
| `ReadImage(const wire::Image*, stamp)` | Copies an image's metadata and bytes into the plain [`Image`](data-types.md#sensors), attaching the supplied simulated-time stamp. |

These converters do not perform additional metre/centimetre or handedness conversions: the plain types already use the wire's ground-frame convention. JPEG and PNG are not decoded by `ReadImage`; use your own codec, as in [`capture_all`](cli.md#capture_all).

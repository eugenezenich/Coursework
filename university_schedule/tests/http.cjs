// Передаём настоящие HTTP-запросы в Nest через пару потоков без открытия TCP-порта.
const http = require("node:http");
const { duplexPair } = require("node:stream");
function localAgent(server) {
  const agent = new http.Agent({ keepAlive: false });
  agent.createConnection = () => {
    const [client, peer] = duplexPair();
    for (const socket of [client, peer]) {
      for (const method of [
        "setTimeout",
        "setNoDelay",
        "setKeepAlive",
        "ref",
        "unref",
      ])
        socket[method] = () => socket;
      socket.destroySoon = () => socket.end();
      socket.remoteAddress = "127.0.0.1";
    }
    server.emit("connection", peer);
    return client;
  };
  return agent;
}
async function localFetch(agent, url, options) {
  const request = new Request(url, options);
  const bytes = Buffer.from(await request.arrayBuffer());
  const headers = Object.fromEntries(request.headers);
  if (bytes.length) headers["content-length"] = String(bytes.length);
  return new Promise((resolve, reject) => {
    http
      .request(url, { agent, method: request.method, headers }, (res) => {
        const chunks = [];
        res.on("data", (chunk) => chunks.push(chunk));
        res.on("error", reject);
        res.on("end", () =>
          resolve(
            new Response(Buffer.concat(chunks), {
              status: res.statusCode,
              headers: res.headers,
            }),
          ),
        );
      })
      .on("error", reject)
      .end(bytes);
  });
}
module.exports = { localAgent, localFetch };

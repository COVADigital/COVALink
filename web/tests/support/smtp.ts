import net from "node:net";

/** What the server answers at each step, or "drop" to cut the connection there. `data` is the reply after the message. */
export interface SmtpScript {
  greeting?: string;
  auth?: string;
  mail?: string;
  rcpt?: string;
  data?: string;
}

/** A mail server that answers as told, for the ways a delivery can fail. It counts the messages it was handed. */
export async function scriptedSmtp(script: SmtpScript = {}) {
  const state = { script, handed: 0 };
  const server = net.createServer((socket) => {
    socket.setEncoding("utf8");
    socket.on("error", () => {});
    const answer = (line: string | undefined, fallback: string) => (line === "drop" ? socket.destroy() : socket.write(`${line ?? fallback}\r\n`));
    let buffer = "";
    let inData = false;
    answer(state.script.greeting, "220 test ESMTP");
    socket.on("data", (chunk) => {
      buffer += chunk;
      let end: number;
      while ((end = buffer.indexOf("\r\n")) !== -1) {
        const line = buffer.slice(0, end);
        buffer = buffer.slice(end + 2);
        if (inData) {
          if (line !== ".") continue;
          inData = false;
          state.handed += 1;
          answer(state.script.data, "250 2.0.0 Queued");
          continue;
        }
        const verb = line.slice(0, 4).toUpperCase();
        if (verb === "EHLO") socket.write("250-test\r\n250 AUTH PLAIN\r\n");
        else if (verb === "AUTH") answer(state.script.auth, "235 2.7.0 OK");
        else if (verb === "MAIL") answer(state.script.mail, "250 2.1.0 OK");
        else if (verb === "RCPT") answer(state.script.rcpt, "250 2.1.5 OK");
        else if (verb === "DATA") {
          inData = true;
          socket.write("354 Go ahead\r\n");
        } else if (verb === "QUIT") socket.end("221 Bye\r\n");
        else socket.write("250 OK\r\n");
      }
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as net.AddressInfo;
  return { port, state, close: () => new Promise<void>((resolve) => server.close(() => resolve())) };
}

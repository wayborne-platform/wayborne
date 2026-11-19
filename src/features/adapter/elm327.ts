import type { Clock } from "@/lib/clock";

/** Why a command produced no usable answer. Every caller must handle each kind. */
export type CommandError =
  /** No claimed reply before the command's timeout. */
  | { kind: "timeout"; command: string }
  /** The adapter answered "?": it does not accept the command. */
  | { kind: "refused"; command: string }
  /** The adapter answered with one of its own error messages, such as NO DATA. */
  | { kind: "adapter-error"; command: string; message: AdapterMessage }
  /** The reply claimed to answer the command but its data could not be read. */
  | { kind: "malformed"; command: string; reply: string }
  /** The channel closed while the command waited. */
  | { kind: "closed"; command: string };

/** The result of one command: its decoded value, or why there is none. */
export type Outcome<T> = { ok: true; value: T } | { ok: false; error: CommandError };

/**
 * One ELM327 command and how to read its reply. `read` gets the reply's lines (prompt, echo,
 * blank lines and SEARCHING... removed) and returns undefined when the reply is not an answer
 * to this command, such as a late reply to an earlier one. The channel then discards it.
 */
export type Command<T> = {
  text: string;
  timeoutMs: number;
  read: (lines: readonly string[]) => Outcome<T> | undefined;
};

/** Error messages an ELM327 prints in place of data. */
export const adapterMessages = [
  "NO DATA",
  "BUS INIT",
  "STOPPED",
  "UNABLE TO CONNECT",
  "CAN ERROR",
] as const;
type AdapterMessage = (typeof adapterMessages)[number];

/** The ELM327 prompt. It ends every reply and is the only reliable boundary between them. */
const prompt = ">";

/** Splits a framed reply into its meaningful lines. */
function replyLines(frame: string, command: string) {
  return (
    frame
      .split(/[\r\n]+/)
      .map((line) => line.trim().toUpperCase())
      // Clones print SEARCHING... while they pick a protocol, and echo the command until ATE0.
      .filter((line) => line !== "" && !line.startsWith("SEARCHING") && line !== command)
  );
}

/**
 * The command channel over a transport: one command at a time, each with a timeout on `clock`.
 * Feed it every notification through `receive`. Replies are framed at the prompt, so a reply split
 * across notifications, or two replies in one, both work. A reply the waiting command does not
 * claim, or one that arrives with nothing waiting, is discarded.
 */
export function createChannel(write: (bytes: Uint8Array) => void, clock: Clock) {
  let buffer = "";
  let open = true;
  let waiting: {
    text: string;
    read: (lines: readonly string[]) => void;
    fail: (error: CommandError) => void;
  } | null = null;
  let queue: Promise<unknown> = Promise.resolve();

  function run<T>(command: Command<T>) {
    return new Promise<Outcome<T>>((resolve) => {
      if (!open) return resolve({ ok: false, error: { kind: "closed", command: command.text } });
      const cancelTimeout = clock.after(command.timeoutMs, () =>
        fail({ kind: "timeout", command: command.text }),
      );
      const finish = (outcome: Outcome<T>) => {
        cancelTimeout();
        waiting = null;
        resolve(outcome);
      };
      const fail = (error: CommandError) => finish({ ok: false, error });
      waiting = {
        text: command.text,
        read: (lines) => {
          const outcome = command.read(lines);
          if (outcome) finish(outcome);
        },
        fail,
      };
      write(Uint8Array.from(`${command.text}\r`, (character) => character.charCodeAt(0)));
    });
  }

  return {
    /** Sends a command after every earlier one has finished, and resolves with its outcome. */
    send<T>(command: Command<T>): Promise<Outcome<T>> {
      const result = queue.then(() => run(command));
      queue = result;
      return result;
    },
    /** Takes bytes from the transport. */
    receive(bytes: Uint8Array) {
      buffer += String.fromCharCode(...bytes);
      let end = buffer.indexOf(prompt);
      while (end >= 0) {
        const frame = buffer.slice(0, end);
        buffer = buffer.slice(end + 1);
        if (waiting) waiting.read(replyLines(frame, waiting.text));
        end = buffer.indexOf(prompt);
      }
    },
    /** Fails the waiting command and every later one with "closed". */
    close() {
      open = false;
      buffer = "";
      waiting?.fail({ kind: "closed", command: waiting.text });
    },
  };
}

/*
 * A small incremental reader for an archive's JSON text. It finds where each element of the
 * top-level `trips` array begins and ends without parsing it, so the importer can parse and check
 * one trip at a time and never hold the whole file, or the whole parsed history, in memory. Any
 * valid JSON layout is accepted: members in any order, any whitespace, the header before or after
 * the trips. It checks only the top-level shape; each element and member it hands back is parsed
 * with JSON.parse by the caller, which catches anything malformed inside them.
 */

/** The text is not one JSON object at the top level, or ends before it closes. */
export class ArchiveShapeError extends Error {}

/** What the reader hands back: each top-level member other than `trips`, and each trip. */
type ScanHandlers = {
  /** A top-level member's key and its value's JSON text. A `trips` that is not an array comes here too. */
  member: (key: string, text: string) => void;
  /** One element of the top-level `trips` array, as JSON text, in order. */
  trip: (text: string) => void;
};

type State =
  | "start"
  | "first-member"
  | "member"
  | "key"
  | "colon"
  | "value"
  | "member-value"
  | "after-member"
  | "first-element"
  | "element-start"
  | "element"
  | "after-element"
  | "done";

/**
 * Starts reading an archive's text. Call `push` with each decoded chunk in order and `end` after
 * the last, which says whether a `trips` array was found; both throw `ArchiveShapeError` as soon as the top-level shape is wrong, and a handler
 * may throw to stop the reading.
 */
export function scanArchive(on: ScanHandlers) {
  let text = "";
  let pos = 0;
  let state: State = "start";
  let key = "";
  let tripsSeen = false;
  /** Where the value being read began, or -1 between values. */
  let start = -1;
  /** Reading a value: nesting depth, whether inside a string, and whether it is a bare word or number. */
  let depth = 0;
  let inString = false;
  let bare = false;
  const blank = /[^ \t\n\r]/g;
  const structural = /["{}[\]]/g;
  const stringEnd = /["\\]/g;
  const bareEnd = /[,\]} \t\n\r]/g;

  const fail = (message: string): never => {
    throw new ArchiveShapeError(message);
  };

  /** The next character that is not whitespace, at `pos`, or null when the text so far ends first. */
  const next = () => {
    blank.lastIndex = pos;
    const found = blank.exec(text);
    if (found === null) {
      pos = text.length;
      return null;
    }
    pos = found.index;
    return text[pos] ?? null;
  };

  /** Begins reading a value at `pos`. */
  const begin = () => {
    start = pos;
    depth = 0;
    inString = false;
    const first = text[pos];
    bare = first !== "{" && first !== "[" && first !== '"';
  };

  /** Reads the value begun at `start` as far as the text goes; true once `pos` is just past its end. */
  const advance = (final: boolean): boolean => {
    if (bare) {
      bareEnd.lastIndex = pos;
      const found = bareEnd.exec(text);
      if (found === null) {
        pos = text.length;
        return final;
      }
      pos = found.index;
      return true;
    }
    for (;;) {
      if (inString) {
        stringEnd.lastIndex = pos;
        const found = stringEnd.exec(text);
        if (found === null || (found[0] === "\\" && found.index + 1 >= text.length)) {
          pos = found === null ? text.length : found.index;
          return false;
        }
        pos = found.index + (found[0] === "\\" ? 2 : 1);
        if (found[0] === '"') {
          inString = false;
          if (depth === 0) return true;
        }
        continue;
      }
      structural.lastIndex = pos;
      const found = structural.exec(text);
      if (found === null) {
        pos = text.length;
        return false;
      }
      pos = found.index + 1;
      if (found[0] === '"') inString = true;
      else if (found[0] === "{" || found[0] === "[") depth += 1;
      else {
        depth -= 1;
        if (depth === 0) return true;
        if (depth < 0) fail("A bracket closes that never opened.");
      }
    }
  };

  /** Takes the value just read and forgets where it began. */
  const take = () => {
    const value = text.slice(start, pos);
    start = -1;
    return value;
  };

  /** Moves through the text as far as it goes. */
  const run = (final: boolean) => {
    for (;;) {
      switch (state) {
        case "start": {
          const c = next();
          if (c === null) return;
          if (c !== "{") fail("The file is not one JSON object.");
          pos += 1;
          state = "first-member";
          break;
        }
        case "first-member":
        case "member": {
          const c = next();
          if (c === null) return;
          if (c === "}" && state === "first-member") {
            pos += 1;
            state = "done";
          } else if (c === '"') {
            begin();
            state = "key";
          } else fail("A member name is missing.");
          break;
        }
        case "key": {
          if (!advance(final)) return;
          const name: unknown = JSON.parse(take());
          key = typeof name === "string" ? name : fail("A member name is not text.");
          state = "colon";
          break;
        }
        case "colon": {
          const c = next();
          if (c === null) return;
          if (c !== ":") fail("A member has no value.");
          pos += 1;
          state = "value";
          break;
        }
        case "value": {
          const c = next();
          if (c === null) return;
          if (key === "trips" && c === "[") {
            if (tripsSeen) fail("The file holds two trip lists.");
            tripsSeen = true;
            pos += 1;
            state = "first-element";
          } else {
            begin();
            state = "member-value";
          }
          break;
        }
        case "member-value": {
          if (!advance(final)) return;
          on.member(key, take());
          state = "after-member";
          break;
        }
        case "after-member": {
          const c = next();
          if (c === null) return;
          if (c !== "," && c !== "}") fail("Two members are not separated by a comma.");
          pos += 1;
          state = c === "," ? "member" : "done";
          break;
        }
        case "first-element":
        case "element-start": {
          const c = next();
          if (c === null) return;
          if (c === "]" && state === "first-element") {
            pos += 1;
            state = "after-member";
          } else if (c === "]" || c === ",") fail("The trip list has an empty place.");
          else {
            begin();
            state = "element";
          }
          break;
        }
        case "element": {
          if (!advance(final)) return;
          on.trip(take());
          state = "after-element";
          break;
        }
        case "after-element": {
          const c = next();
          if (c === null) return;
          if (c !== "," && c !== "]") fail("Two trips are not separated by a comma.");
          pos += 1;
          state = c === "," ? "element-start" : "after-member";
          break;
        }
        case "done": {
          if (next() !== null) fail("The file goes on after its JSON object.");
          return;
        }
      }
    }
  };

  /** Drops the text already read, keeping any value still being read. */
  const compact = () => {
    const keep = start >= 0 ? start : pos;
    text = text.slice(keep);
    pos -= keep;
    if (start >= 0) start = 0;
  };

  return {
    push(chunk: string) {
      text += chunk;
      run(false);
      compact();
    },
    /** Finishes the reading; true when the object had a `trips` array. */
    end() {
      run(true);
      if (state !== "done") fail("The file ends before its JSON object closes.");
      return tripsSeen;
    },
  };
}

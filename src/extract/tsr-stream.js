import { ExtractionError } from "./errors.js";

function extractTsrScript(html) {
  let best = null;
  const re = /<script\b[^>]*>([\s\S]*?)<\/script>/gi;
  let match;
  while ((match = re.exec(html))) {
    const body = match[1];
    if (!body.includes("$_TSR.router")) continue;
    if (!best || body.length > best.length) best = body;
  }
  return best;
}

// TanStack Start serialises the router payload as JS literals ($R[n]=<value>),
// not JSON. Parse it as data instead of executing page scripts.
class TsrParser {
  constructor(text) {
    this.text = text;
    this.pos = 0;
  }

  error(message) {
    throw new ExtractionError(`TSR payload: ${message} at offset ${this.pos}`);
  }

  skipSpace() {
    while (this.pos < this.text.length && /\s/.test(this.text[this.pos])) this.pos += 1;
  }

  parseValue() {
    this.skipSpace();
    const ch = this.text[this.pos];
    if (ch === "{") return this.parseObject();
    if (ch === "[") return this.parseArray();
    if (ch === '"' || ch === "'") return this.parseString();
    if (ch === "!") {
      const flag = this.text[this.pos + 1];
      this.pos += 2;
      if (flag === "0") return true;
      if (flag === "1") return false;
      this.error(`unsupported negation !${flag}`);
    }
    if (ch === "$") {
      const assignment = /^\$R\[\d+\]\s*=/.exec(this.text.slice(this.pos));
      if (!assignment) this.error("unsupported $R reference");
      this.pos += assignment[0].length;
      return this.parseValue();
    }
    const rest = this.text.slice(this.pos);
    const number = /^-?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/.exec(rest);
    if (number) {
      this.pos += number[0].length;
      return Number(number[0]);
    }
    const ident = /^[A-Za-z_$][\w$]*/.exec(rest);
    if (ident) {
      const word = ident[0];
      this.pos += word.length;
      if (word === "true") return true;
      if (word === "false") return false;
      if (word === "null") return null;
      if (word === "undefined") return undefined;
      if (word === "void") {
        this.parseValue();
        return undefined;
      }
      this.error(`unexpected identifier ${word}`);
    }
    this.error(`unexpected character ${JSON.stringify(ch)}`);
  }

  parseString() {
    const quote = this.text[this.pos];
    this.pos += 1;
    let out = "";
    while (this.pos < this.text.length) {
      const ch = this.text[this.pos];
      if (ch === quote) {
        this.pos += 1;
        return out;
      }
      if (ch === "\\") {
        const esc = this.text[this.pos + 1];
        this.pos += 2;
        if (esc === "n") out += "\n";
        else if (esc === "r") out += "\r";
        else if (esc === "t") out += "\t";
        else if (esc === "b") out += "\b";
        else if (esc === "f") out += "\f";
        else if (esc === "u" || esc === "x") {
          const size = esc === "u" ? 4 : 2;
          const hex = this.text.slice(this.pos, this.pos + size);
          this.pos += size;
          if (!new RegExp(`^[0-9a-fA-F]{${size}}$`).test(hex)) this.error("invalid escape");
          out += String.fromCharCode(parseInt(hex, 16));
        } else out += esc;
        continue;
      }
      out += ch;
      this.pos += 1;
    }
    this.error("unterminated string");
  }

  parseObject() {
    this.pos += 1;
    const out = {};
    while (true) {
      this.skipSpace();
      if (this.text[this.pos] === "}") {
        this.pos += 1;
        return out;
      }
      let key;
      const ch = this.text[this.pos];
      if (ch === '"' || ch === "'") key = this.parseString();
      else {
        const ident = /^(?:[A-Za-z_$][\w$]*|\d+)/.exec(this.text.slice(this.pos));
        if (!ident) this.error("expected object key");
        key = ident[0];
        this.pos += key.length;
      }
      this.skipSpace();
      if (this.text[this.pos] !== ":") this.error("expected ':'");
      this.pos += 1;
      Object.defineProperty(out, key, {
        value: this.parseValue(),
        enumerable: true,
        writable: true,
        configurable: true,
      });
      this.skipSpace();
      if (this.text[this.pos] === ",") {
        this.pos += 1;
        continue;
      }
      if (this.text[this.pos] === "}") {
        this.pos += 1;
        return out;
      }
      this.error("expected ',' or '}'");
    }
  }

  parseArray() {
    this.pos += 1;
    const out = [];
    while (true) {
      this.skipSpace();
      if (this.text[this.pos] === "]") {
        this.pos += 1;
        return out;
      }
      out.push(this.parseValue());
      this.skipSpace();
      if (this.text[this.pos] === ",") {
        this.pos += 1;
        continue;
      }
      if (this.text[this.pos] === "]") {
        this.pos += 1;
        return out;
      }
      this.error("expected ',' or ']'");
    }
  }
}

export function parseTsr(html) {
  if (typeof html !== "string" || html.length === 0) {
    throw new ExtractionError("Page HTML is empty");
  }
  const script = extractTsrScript(html);
  if (!script) throw new ExtractionError("No TSR payload found in page HTML");
  const marker = /\$_TSR\.router\s*=\s*\(\$R\s*=>/.exec(script);
  if (!marker) throw new ExtractionError("TSR router payload not found in page HTML");
  const parser = new TsrParser(script.slice(marker.index + marker[0].length));
  return parser.parseValue();
}

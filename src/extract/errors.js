export class ExtractionError extends Error {
  constructor(message) {
    super(message);
    this.name = "ExtractionError";
    this.code = "extraction_failed";
  }
}

// An error that the app answers with a given HTTP status and a JSON { error } body.
export class HttpError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

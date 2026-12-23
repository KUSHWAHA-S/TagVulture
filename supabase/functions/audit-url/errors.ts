export class AuditError extends Error {
  code: string;

  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

// AuditError with a code separates expected problems (site down, not HTML) from real bugs. Expected problems show 
// their friendly message to the user. Bugs show a general message, so internal details like stack traces
//  or database errors never leak.
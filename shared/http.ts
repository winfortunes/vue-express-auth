// Константы совместимы с запуском TypeScript в Node.js без трансформации enum.
export const HttpStatus = {
  Created: 201,
  Accepted: 202,
  NoContent: 204,
  BadRequest: 400,
  Unauthorized: 401,
  Forbidden: 403,
  NotFound: 404,
  Conflict: 409,
  PayloadTooLarge: 413,
  UnsupportedMediaType: 415,
  InternalServerError: 500,
  ServiceUnavailable: 503,
} as const

export type HttpStatus = typeof HttpStatus[keyof typeof HttpStatus]

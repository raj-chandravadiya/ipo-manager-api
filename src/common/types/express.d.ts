import type { AuthUserPayload } from '../../modules/users/user.types.js';

declare global {
  namespace Express {
    interface Request {
      user?: AuthUserPayload;
    }
  }
}

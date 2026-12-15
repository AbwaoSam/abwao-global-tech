import "express";

declare global {
  namespace Express {
    interface Request {
      user?: {
        id: string;
        email: string;
        tokenVersion: number;
      };
    }
  }
}

export {};

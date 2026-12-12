import { CanActivate, ExecutionContext, HttpException, HttpStatus, Injectable } from '@nestjs/common';

const WINDOW_MS = 60_000;
const LIMIT = Number(process.env.RATE_LIMIT_PER_MIN ?? 600);

@Injectable()
export class RateLimitGuard implements CanActivate {
    private hits = new Map<string, { count: number; reset: number }>();

    canActivate(ctx: ExecutionContext): boolean {
        const req = ctx.switchToHttp().getRequest();
        const now = Date.now();
        if (this.hits.size > 10000) {
            for (const [k, v] of this.hits) if (v.reset <= now) this.hits.delete(k);
        }
        const key = `${req.ip}|${req.method}|${req.route?.path ?? req.url}`;
        let h = this.hits.get(key);
        if (!h || h.reset <= now) {
            h = { count: 0, reset: now + WINDOW_MS };
            this.hits.set(key, h);
        }
        if (++h.count > LIMIT) {
            throw new HttpException('Too many requests, slow down', HttpStatus.TOO_MANY_REQUESTS);
        }
        return true;
    }
}
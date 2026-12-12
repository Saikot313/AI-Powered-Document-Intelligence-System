import { ExecutionContext, HttpException } from '@nestjs/common';

const ctx = (ip: string, path = '/api/documents') =>
    ({ switchToHttp: () => ({ getRequest: () => ({ ip, method: 'POST', route: { path } }) }) }) as unknown as ExecutionContext;

describe('RateLimitGuard', () => {
    let Guard: any;
    beforeAll(() => {
        process.env.RATE_LIMIT_PER_MIN = '3'; // the limit is read when the module loads
        Guard = require('../src/rate-limit.guard').RateLimitGuard;
    });

    it('allows requests under the limit and blocks the next one with 429', () => {
        const g = new Guard();
        for (let i = 0; i < 3; i++) expect(g.canActivate(ctx('1.1.1.1'))).toBe(true);
        try {
            g.canActivate(ctx('1.1.1.1'));
            fail('expected 429');
        } catch (e: any) {
            expect(e).toBeInstanceOf(HttpException);
            expect(e.getStatus()).toBe(429);
        }
    });

    it('counts clients and routes separately', () => {
        const g = new Guard();
        for (let i = 0; i < 3; i++) g.canActivate(ctx('2.2.2.2'));
        expect(g.canActivate(ctx('3.3.3.3'))).toBe(true);
        expect(g.canActivate(ctx('2.2.2.2', '/api/search'))).toBe(true);
    });
});
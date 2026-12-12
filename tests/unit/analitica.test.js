import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest';
import { cspConHost } from '../../tools/csp.js';

const CSP = "default-src 'self'; script-src 'self'; connect-src 'self' https://x.supabase.co; object-src 'none';";
const HOST = 'https://cloud.umami.is';

describe('cspConHost', () => {
    it('abre el host en script-src y connect-src y nada mas', () => {
        const out = cspConHost(CSP, HOST, true);
        expect(out).toBe("default-src 'self'; script-src 'self' https://cloud.umami.is; connect-src 'self' https://cloud.umami.is https://x.supabase.co; object-src 'none';");
    });
    it('es idempotente y se puede cerrar', () => {
        const abierto = cspConHost(cspConHost(CSP, HOST, true), HOST, true);
        expect(abierto.match(/cloud\.umami\.is/g)).toHaveLength(2);
        expect(cspConHost(abierto, HOST, false)).toBe(CSP);
    });
    it('puede abrir un host solo en connect-src (el gateway que recibe los datos)', () => {
        const out = cspConHost(CSP, 'https://gateway.umami.is', true, ['connect-src']);
        expect(out).toBe("default-src 'self'; script-src 'self'; connect-src 'self' https://gateway.umami.is https://x.supabase.co; object-src 'none';");
    });
});

describe('AnimeDestiny.track', () => {
    beforeAll(async () => {
        await import('../../js/core/namespace.js');
    });
    afterEach(() => { delete window.umami; });

    it('sin Umami no hace nada', () => {
        expect(() => window.AnimeDestiny.track('reto-jugado')).not.toThrow();
    });
    it('con Umami manda el evento', () => {
        window.umami = { track: vi.fn() };
        window.AnimeDestiny.track('registro');
        expect(window.umami.track).toHaveBeenCalledWith('registro');
    });
    it('si Umami falla, la pagina sigue', () => {
        window.umami = { track: () => { throw new Error('bloqueado'); } };
        expect(() => window.AnimeDestiny.track('compartir')).not.toThrow();
    });
});

describe('misiones -> analitica', () => {
    beforeAll(async () => {
        window.getCurrentUserIdSafe = () => null; // sin cuenta
        await import('../../js/core/missions.js');
    });
    beforeEach(() => { window.AnimeDestiny.track = vi.fn(); });

    it('cuenta las acciones aunque no haya sesion', () => {
        window.AppMissions.track('quiz_win');
        window.AppMissions.track('share');
        expect(window.AnimeDestiny.track.mock.calls).toEqual([['reto-ganado'], ['compartir']]);
    });
    it('no duplica las visitas ni las fichas abiertas', () => {
        window.AppMissions.track('visit');
        window.AppMissions.track('detail');
        expect(window.AnimeDestiny.track).not.toHaveBeenCalled();
    });
});

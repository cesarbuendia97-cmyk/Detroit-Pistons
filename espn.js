// Descarga de ESPN el último partido real de cada jugador. Funciona en el navegador y en Node.
(function (root) {
  const WEB = "https://site.web.api.espn.com/apis/common/v3/sports/basketball/nba";
  const SITE = "https://site.api.espn.com/apis/site/v2/sports/basketball/nba";
  const CORE = "https://sports.core.api.espn.com/v2/sports/basketball/leagues/nba";
  const TYPE = { 1: "Pretemporada", 2: "Temporada regular", 3: "Playoffs", 5: "Play-In" };
  const get = async (url) => { for (let i = 0; i < 3; i++) { try { const r = await fetch(url); if (r.ok) return r.json(); } catch {} } return null; };
  const num = (v) => +v || 0;
  const avg = (gs, k) => +(gs.reduce((t, g) => t + num(g.s[k]), 0) / gs.length).toFixed(1);

  async function playerGames(id, season) {
    const g = await get(`${WEB}/athletes/${id}/gamelog?season=${season}`);
    if (!g || !g.events) return [];
    const out = [];
    for (const st of g.seasonTypes || []) {
      const type = /Postseason/.test(st.displayName) ? 3 : /Preseason/.test(st.displayName) ? 1 : /Play-?In/i.test(st.displayName) ? 5 : 2;
      for (const c of st.categories || []) for (const e of c.events || []) {
        const ev = g.events[e.eventId]; if (!ev) continue;
        const s = {}; g.labels.forEach((l, i) => (s[l] = e.stats[i]));
        out.push({ eventId: e.eventId, date: ev.gameDate, type, s, ev });
      }
    }
    return out.sort((a, b) => new Date(b.date) - new Date(a.date));
  }

  async function teamLast(teamId, season, cache) {
    if (teamId in cache) return cache[teamId];
    return (cache[teamId] = (async () => {
      let best = null;
      const all = await Promise.all([1, 2, 3, 5].map((st) => get(`${SITE}/teams/${teamId}/schedule?season=${season}&seasontype=${st}`)));
      for (const d of all) for (const e of d?.events || []) {
        if (e.competitions?.[0]?.status?.type?.completed && (!best || new Date(e.date) > new Date(best.date))) best = { date: e.date, name: e.shortName, id: e.id };
      }
      return best;
    })());
  }

  // Línea de estadísticas de un partido del gamelog
  function gameLine(g) {
    if (!g) return null;
    const ev = g.ev, s = g.s;
    return {
      id: g.eventId, date: g.date, type: TYPE[g.type],
      atVs: ev.atVs, opp: ev.opponent?.abbreviation, oppName: ev.opponent?.displayName,
      result: ev.gameResult, score: ev.score, team: ev.team?.abbreviation,
      min: num(s.MIN), pts: num(s.PTS), reb: num(s.REB), ast: num(s.AST),
      stl: num(s.STL), blk: num(s.BLK), to: num(s.TO), pf: num(s.PF),
      fg: s.FG, fgPct: s["FG%"], tp: s["3PT"], ft: s.FT,
      url: `https://www.espn.com/nba/boxscore/_/gameId/${g.eventId}`,
    };
  }

  async function player(p, season, cache, photo) {
    const [a0, g0] = await Promise.all([get(`${WEB}/athletes/${p.id}`), playerGames(p.id, season)]);
    const a = a0?.athlete || {};
    const games = g0.length ? g0 : await playerGames(p.id, season - 1);
    const last = games[0];
    const inj = (a.injuries || [])[0];
    const team = a.team ? { id: a.team.id, abbr: a.team.abbreviation, name: a.team.displayName } : null;
    const tl = team ? await teamLast(team.id, season, cache) : null;
    const lastGame = gameLine(last);
    const same = games.filter((g) => g.type === last?.type);
    return {
      ...p, team, status: a.status?.name || null,
      injury: inj ? { status: inj.status, note: inj.shortComment || "", date: inj.date } : null,
      photo: await photo(p.id),
      lastGame,
      recent: same.slice(0, 5).map((g) => ({ pts: num(g.s.PTS), min: num(g.s.MIN), date: g.date, opp: g.ev.opponent?.abbreviation })),
      avg: same.length ? { gp: same.length, pts: avg(same, "PTS"), reb: avg(same, "REB"), ast: avg(same, "AST"), min: avg(same, "MIN") } : null,
      teamLast: tl,
      missedLast: !!(tl && last && tl.id !== last.eventId && new Date(tl.date) > new Date(last.date)),
      espn: `https://www.espn.com/nba/player/_/id/${p.id}`,
    };
  }

  const seasonOf = (d) => (d.getUTCMonth() >= 8 ? d.getUTCFullYear() + 1 : d.getUTCFullYear());

  // roster: [{name,id,pos,age,ovr,tags}]; photo(id) -> url o data URI
  async function buildData(roster, photo) {
    const now = new Date();
    const season = seasonOf(now);
    const cache = {};
    const players = await Promise.all(roster.map((p) => player(p, season, cache, photo)));
    if (!players.some((p) => p.lastGame)) throw new Error("ESPN no devolvió partidos");
    return { updated: now.toISOString(), season, players };
  }

  // Ejecuta fn sobre items de n en n, para no lanzar cientos de peticiones a la vez
  async function pool(items, n, fn) {
    const out = new Array(items.length);
    let i = 0;
    await Promise.all(Array.from({ length: n }, async () => { while (i < items.length) { const k = i++; out[k] = await fn(items[k]); } }));
    return out;
  }

  const split = (s) => String(s || "").split("-").map(Number);
  const pct = (m, a) => (a ? +((m / a) * 100).toFixed(1) : null);

  // Promedios de una lista de partidos; los porcentajes salen de los totales de tiros
  function averages(gs) {
    if (!gs.length) return null;
    const sum = (f) => gs.reduce((t, g) => t + f(g), 0);
    const shots = (k) => { const m = sum((g) => split(g.s[k])[0] || 0), a = sum((g) => split(g.s[k])[1] || 0); return { m, a }; };
    const fg = shots("FG"), tp = shots("3PT"), ft = shots("FT");
    return {
      gp: gs.length, min: avg(gs, "MIN"), pts: avg(gs, "PTS"), reb: avg(gs, "REB"), ast: avg(gs, "AST"),
      stl: avg(gs, "STL"), blk: avg(gs, "BLK"), to: avg(gs, "TO"),
      tpm: +(tp.m / gs.length).toFixed(1), fgPct: pct(fg.m, fg.a), tpPct: pct(tp.m, tp.a), ftPct: pct(ft.m, ft.a),
    };
  }

  // Novatos de la temporada: jugadores sin experiencia previa en las plantillas de los 30 equipos
  async function buildRookies(photo) {
    const now = new Date();
    const season = seasonOf(now);
    const t0 = await get(`${SITE}/teams`);
    let teams = (t0?.sports?.[0]?.leagues?.[0]?.teams || []).map((x) => x.team);
    if (!teams.length) teams = Array.from({ length: 30 }, (_, i) => ({ id: String(i + 1) }));
    const all = (await pool(teams, 6, async (t) => {
      const d = await get(`${SITE}/teams/${t.id}/roster`);
      const team = { id: String(t.id), abbr: d?.team?.abbreviation || t.abbreviation, name: d?.team?.displayName || t.displayName };
      return (d?.athletes || []).flatMap((a) => a.items || [a]).map((a) => ({ a, team }));
    })).flat();
    if (!all.length) throw new Error("ESPN no devolvió plantillas");

    // Normalmente la plantilla trae los años de experiencia; si no, se decide por el año del draft
    const hasExp = all.some(({ a }) => a.experience && "years" in a.experience);
    const candidates = hasExp ? all.filter(({ a }) => a.experience?.years === 0) : all;
    const players = (await pool(candidates, 8, async ({ a, team }) => {
      const info = (await get(`${WEB}/athletes/${a.id}`))?.athlete || {};
      // El draft no siempre viene en la ficha; la API "core" de ESPN sí lo trae
      const dr = info.draft || a.draft || (await get(`${CORE}/athletes/${a.id}`))?.draft;
      if (!hasExp && !(dr?.year === season - 1 || /rookie/i.test(info.displayExperience || ""))) return null;
      const games = await playerGames(a.id, season);
      return {
        id: String(a.id), name: a.displayName || a.fullName, pos: a.position?.abbreviation || info.position?.abbreviation || "",
        age: a.age ?? info.age ?? null, team,
        draft: dr ? { year: dr.year, round: dr.round, pick: dr.selection, text: dr.displayText || "" } : null,
        photo: await photo(a.id),
        lastGame: gameLine(games[0]),
        rs: averages(games.filter((g) => g.type === 2)),
        pre: averages(games.filter((g) => g.type === 1)),
        espn: `https://www.espn.com/nba/player/_/id/${a.id}`,
      };
    })).filter(Boolean);
    if (!players.length) throw new Error("ESPN no devolvió novatos");
    return { updated: now.toISOString(), season, players };
  }

  // Percentil (0-100) de cada valor dentro de la lista
  function pctRank(vals) {
    const sorted = [...vals].sort((a, b) => a - b), n = vals.length;
    return vals.map((v) => (n < 2 ? 50 : Math.round((sorted.filter((x) => x < v).length / (n - 1)) * 100)));
  }

  // Pequeñas minas: exteriores suplentes o jóvenes, con poco protagonismo todavía, que tiran bien de 3,
  // defienden fuera y van a más. cfg: { exclude: [ids], vigilados: [ids], ratings2k: {id: media} }
  async function buildMinas(photo, cfg = {}) {
    const now = new Date();
    const season = seasonOf(now);
    const d = await get(`${WEB}/statistics/byathlete?isqualified=false&limit=1000&season=${season}&seasontype=2`);
    if (!d?.athletes?.length) throw new Error("ESPN no devolvió estadísticas de la liga");
    const names = {};
    for (const c of d.categories || []) names[c.name] = c.names;
    const st = (x, cat, k) => { const c = x.categories.find((c) => c.name === cat); return c ? num(c.totals[names[cat].indexOf(k)]) : 0; };
    const exclude = new Set(cfg.exclude || []), watch = new Set(cfg.vigilados || []), r2k = cfg.ratings2k || {};

    const base = d.athletes.map((x) => {
      const a = x.athlete;
      return {
        id: String(a.id), name: a.displayName, pos: a.position?.abbreviation || "", age: a.age ?? null,
        team: { id: String(a.teamId || ""), abbr: a.teamShortName || "" },
        r2k: r2k[a.id] ?? null, watch: watch.has(String(a.id)),
        s: {
          gp: st(x, "general", "gamesPlayed"), min: st(x, "general", "avgMinutes"), minT: st(x, "general", "minutes"),
          pts: st(x, "offensive", "avgPoints"), ast: st(x, "offensive", "avgAssists"), reb: st(x, "general", "avgRebounds"),
          tpm: st(x, "offensive", "avgThreePointFieldGoalsMade"), tpa: st(x, "offensive", "avgThreePointFieldGoalsAttempted"),
          tpP: st(x, "offensive", "threePointFieldGoalPct"),
          tpmT: st(x, "offensive", "threePointFieldGoalsMade"), tpaT: st(x, "offensive", "threePointFieldGoalsAttempted"),
          stl: st(x, "defensive", "avgSteals"), blk: st(x, "defensive", "avgBlocks"),
        },
      };
    });
    // Exteriores (no pívots) de hasta 30 años que tiran de 3, con minutos de verdad pero sin ser todavía
    // titulares estrella: es el perfil que suele estar por debajo de 74 de media y puede subir en la actualización
    let cand = base.filter((p) => p.watch || (
      !exclude.has(p.id) && !/^C/.test(p.pos) && p.s.gp >= 5 && p.s.min >= 8 && p.s.min < 30 && p.s.pts < 14 &&
      p.s.tpa >= 1 && (p.age ?? 0) <= 30 && !(p.r2k != null && p.r2k >= 74)
    ));

    // Calendario de cada equipo, para saber si un jugador se está quedando fuera de la rotación
    const sched = {};
    await pool([...new Set(cand.map((p) => p.team.id).filter(Boolean))], 6, async (t) => {
      const sc = await get(`${SITE}/teams/${t}/schedule?season=${season}&seasontype=2`);
      sched[t] = (sc?.events || []).filter((e) => e.competitions?.[0]?.status?.type?.completed)
        .map((e) => ({ id: String(e.id), date: e.date })).sort((a, b) => new Date(b.date) - new Date(a.date));
    });

    // Últimos 10 partidos de cada candidato, para ver quién va a más
    await pool(cand, 8, async (p) => {
      const [games, info] = await Promise.all([playerGames(p.id, season), get(`${WEB}/athletes/${p.id}`)]);
      const rs = games.filter((g) => g.type === 2);
      const l = rs.slice(0, 10);
      p.last = rs[0] ? { date: rs[0].date, opp: rs[0].ev.opponent?.abbreviation, atVs: rs[0].ev.atVs } : null;
      // Partidos de su equipo desde la última vez que jugó, y minutos por partido del equipo en los últimos 10 (sin jugar cuenta 0)
      const tg = sched[p.team.id] || [];
      if (tg.length) {
        const i = rs[0] ? tg.findIndex((e) => e.id === String(rs[0].eventId)) : tg.length;
        p.missed = i >= 0 ? i : tg.filter((e) => new Date(e.date) > new Date(rs[0].date)).length;
        const last10 = new Set(tg.slice(0, 10).map((e) => e.id));
        p.minT10 = +(rs.filter((g) => last10.has(String(g.eventId))).reduce((t, g) => t + num(g.s.MIN), 0) / Math.min(10, tg.length)).toFixed(1);
      }
      const inj = info?.athlete?.injuries?.[0];
      if (inj) p.inj = { status: inj.status, type: inj.details?.type || "", ret: inj.details?.returnDate || null, note: inj.shortComment || "" };
      p.l10 = l.length ? { ...averages(l), tpmT: l.reduce((t, g) => t + (split(g.s["3PT"])[0] || 0), 0), tpaT: l.reduce((t, g) => t + (split(g.s["3PT"])[1] || 0), 0) } : null;
      p.photo = await photo(p.id);
      p.espn = `https://www.espn.com/nba/player/_/id/${p.id}`;
    });

    // Fuera los que llevan más de 3 semanas sin jugar (lesionados o fuera de la rotación), salvo tus vigilados
    cand = cand.filter((p) => p.watch || (p.last && (now - new Date(p.last.date)) / 864e5 <= 21));

    // Notas 0-100 por percentil dentro de los candidatos
    const shrink = (m, a, k) => (m + 0.36 * k) / (a + k);  // % de triples corregido por pocos intentos
    const per36 = (v, min) => (min ? (v / min) * 36 : 0);
    const f = cand.map((p) => {
      const s = p.s, l = p.l10;
      const t3 = shrink(s.tpmT, s.tpaT, 30), t3l = l ? shrink(l.tpmT, l.tpaT, 15) : t3;
      return {
        t3, tpa36: s.minT ? (s.tpaT / s.minT) * 36 : 0,
        stl36: per36(s.stl, s.min), blk36: per36(s.blk, s.min),
        dMin: p.minT10 != null ? p.minT10 - s.min : l ? l.min - s.min : 0, d3: t3l - t3, dPts: l ? per36(l.pts, l.min) - per36(s.pts, s.min) : 0,
        young: -(p.age ?? 30),
      };
    });
    const P = (k) => pctRank(f.map((x) => x[k]));
    const [t3, tpa, stl, blk, dMin, d3, dPts, young] = ["t3", "tpa36", "stl36", "blk36", "dMin", "d3", "dPts", "young"].map(P);
    cand.forEach((p, i) => {
      p.tiro = Math.round(0.6 * t3[i] + 0.4 * tpa[i]);
      p.def = Math.round(0.75 * stl[i] + 0.25 * blk[i]);
      p.racha = Math.round(0.5 * dMin[i] + 0.25 * d3[i] + 0.25 * dPts[i]);
      p.nota = Math.round(0.36 * p.tiro + 0.32 * p.def + 0.2 * p.racha + 0.12 * young[i]);
      p.t3adj = +(f[i].t3 * 100).toFixed(1);
      delete p.s.minT;
    });
    cand.sort((a, b) => b.nota - a.nota);
    // Los 80 mejores más tus vigilados, para que la página no pese demasiado
    const players = cand.filter((p, i) => i < 80 || p.watch);
    return { updated: now.toISOString(), season, total: base.length, pool: cand.length, players };
  }

  const photoUrl = (id) => `https://a.espncdn.com/combiner/i?img=/i/headshots/nba/players/full/${id}.png&w=144&h=105`;
  root.ESPN = { buildData, buildRookies, buildMinas, photoUrl };
  if (typeof module !== "undefined") module.exports = root.ESPN;
})(typeof window !== "undefined" ? window : globalThis);

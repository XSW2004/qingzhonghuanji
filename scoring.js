(function (root) {
  'use strict';

  const FACTOR_KEYS = [
    'deadline',
    'importance',
    'energyFit',
    'durationFit',
    'locationFit',
    'neglect',
    'urgent',
  ];

  const DEFAULT_WEIGHTS = Object.freeze({
    deadline: 26,
    importance: 24,
    energyFit: 14,
    durationFit: 16,
    locationFit: 10,
    neglect: 6,
    urgent: 4,
  });

  const PRESETS = Object.freeze({
    balanced: { ...DEFAULT_WEIGHTS },
    deadline: {
      deadline: 40, importance: 30, energyFit: 8, durationFit: 10,
      locationFit: 6, neglect: 3, urgent: 3,
    },
    energy: {
      deadline: 15, importance: 20, energyFit: 30, durationFit: 12,
      locationFit: 8, neglect: 10, urgent: 5,
    },
    quick: {
      deadline: 15, importance: 14, energyFit: 12, durationFit: 34,
      locationFit: 15, neglect: 6, urgent: 4,
    },
  });

  const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

  function normalizeWeights(weights = DEFAULT_WEIGHTS) {
    const safe = {};
    let total = 0;
    FACTOR_KEYS.forEach((key) => {
      const value = Number(weights[key]);
      safe[key] = Number.isFinite(value) && value > 0 ? value : 0;
      total += safe[key];
    });
    if (total <= 0) {
      FACTOR_KEYS.forEach((key) => { safe[key] = 1 / FACTOR_KEYS.length; });
      return safe;
    }
    FACTOR_KEYS.forEach((key) => { safe[key] /= total; });
    return safe;
  }

  function deadlineFactor(deadline, now) {
    if (!deadline) return 0.1;
    const timestamp = new Date(deadline).getTime();
    if (!Number.isFinite(timestamp)) return 0.1;
    const hours = (timestamp - now) / 3600000;
    if (hours <= 0) return 1;
    if (hours <= 6) return 0.95;
    if (hours <= 24) return 0.86;
    if (hours <= 72) return 0.7;
    if (hours <= 168) return 0.52;
    if (hours <= 336) return 0.34;
    if (hours <= 720) return 0.18;
    return 0.08;
  }

  function locationMatches(taskLocation, currentLocation) {
    const taskPlace = String(taskLocation || '任意').trim().toLowerCase();
    const currentPlace = String(currentLocation || '任意').trim().toLowerCase();
    return taskPlace === '任意' || currentPlace === '任意' || taskPlace === currentPlace;
  }

  function evaluateTask(task, context, weights, now = Date.now()) {
    const normalized = normalizeWeights(weights);
    const available = Math.max(1, Number(context.availableMinutes) || 1);
    const duration = Math.max(1, Number(task.duration) || 1);
    const contextEnergy = clamp(Number(context.energy) || 3, 1, 5);
    const taskEnergy = clamp(Number(task.energy) || 3, 1, 5);
    const timeFits = duration <= available;
    const placeFits = locationMatches(task.location, context.location);
    const durationRatio = duration / available;
    const neglectAnchor = task.lastDoneAt || task.createdAt || now;
    const daysNeglected = Math.max(0, (now - new Date(neglectAnchor).getTime()) / 86400000);

    const factors = {
      deadline: deadlineFactor(task.deadline, now),
      importance: clamp((Number(task.importance) || 1) / 5, 0.2, 1),
      energyFit: 1 - Math.abs(taskEnergy - contextEnergy) / 4,
      durationFit: timeFits ? clamp(1 - Math.abs(durationRatio - 0.7) / 0.7, 0.22, 1) : 0,
      locationFit: placeFits ? 1 : 0,
      neglect: clamp(daysNeglected / 14, 0, 1),
      urgent: task.urgent ? 1 : 0,
    };

    const contributions = {};
    FACTOR_KEYS.forEach((key) => {
      contributions[key] = factors[key] * normalized[key];
    });

    const baseScore = FACTOR_KEYS.reduce((sum, key) => sum + contributions[key], 0) * 100;
    let penalty = 1;
    if (!timeFits) penalty *= 0.55;
    if (!placeFits) penalty *= (context.mode === 'hybrid' ? 0.74 : 0.84);
    const score = clamp(Math.round(baseScore * penalty), 0, 100);
    const warnings = [];
    if (!timeFits) warnings.push(`预计需要 ${duration} 分钟，超过当前可用的 ${available} 分钟`);
    if (!placeFits) warnings.push(`场所不符：需要「${task.location || '指定场所'}」，当前在「${context.location || '未设置'}」`);

    return {
      task,
      score,
      baseScore: Math.round(baseScore),
      factors,
      contributions,
      timeFits,
      locationMatch: placeFits,
      warnings,
    };
  }

  function rankTasks(tasks, context, weights = DEFAULT_WEIGHTS, now = Date.now()) {
    const mode = context.mode || 'hybrid';
    return tasks
      .map((task) => {
        const result = evaluateTask(task, { ...context, mode }, weights, now);
        const blocked = mode === 'strict'
          ? !(result.timeFits && result.locationMatch)
          : mode === 'hybrid'
            ? !result.timeFits
            : false;
        return { ...result, blocked };
      })
      .sort((a, b) => {
        if (a.blocked !== b.blocked) return a.blocked ? 1 : -1;
        if (b.score !== a.score) return b.score - a.score;
        return new Date(a.task.deadline || 8640000000000000) - new Date(b.task.deadline || 8640000000000000);
      });
  }

  function buildTaskPlan(tasks, context, weights = DEFAULT_WEIGHTS, now = Date.now(), options = {}) {
    const limit = Math.max(1, Math.min(8, Number(options.limit) || 4));
    const excludedIds = new Set(Array.isArray(options.excludedIds) ? options.excludedIds : []);
    let pool = tasks.filter((task) => !excludedIds.has(task.id));
    let remainingMinutes = Math.max(1, Number(context.availableMinutes) || 1);
    let totalDuration = 0;
    const items = [];

    while (items.length < limit && pool.length) {
      const ranked = rankTasks(pool, { ...context, availableMinutes: remainingMinutes }, weights, now);
      const candidate = ranked.find((result) => !result.blocked && result.timeFits);
      if (!candidate) break;
      const duration = Math.max(1, Number(candidate.task.duration) || 1);
      remainingMinutes = Math.max(0, remainingMinutes - duration);
      totalDuration += duration;
      items.push({
        ...candidate,
        order: items.length + 1,
        startOffset: totalDuration - duration,
        remainingAfter: remainingMinutes,
      });
      pool = pool.filter((task) => task.id !== candidate.task.id);
    }

    return {
      items,
      totalDuration,
      remainingMinutes,
      availableMinutes: Math.max(1, Number(context.availableMinutes) || 1),
    };
  }

  const api = {
    FACTOR_KEYS,
    DEFAULT_WEIGHTS,
    PRESETS,
    normalizeWeights,
    deadlineFactor,
    locationMatches,
    evaluateTask,
    rankTasks,
    buildTaskPlan,
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.PriorityCore = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);

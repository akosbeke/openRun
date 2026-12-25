// The sections of the review list in the order a runner meets them, each with the entries it holds.
// An entry belongs to the section that names the longest part of its path
export const SECTIONS = {
  welcome: ['welcome'],
  noPlan: ['plan.none'],
  setupFrame: ['setup.progress', 'setup.recommended', 'setup.nextPlan'],
  setupKind: ['setup.step.kind', 'setup.kind'],
  setupRace: [
    'setup.step.race',
    'setup.race',
    'shared.distanceLabel',
    'shared.distanceTitle',
    'shared.distanceHint',
    'shared.raceTimeHint',
    'shared.goalTimeHint',
  ],
  setupBase: ['setup.step.base', 'setup.base'],
  setupRecovery: ['setup.step.recovery', 'setup.recovery'],
  setupYou: ['setup.step.you', 'setup.you'],
  setupWeek: ['setup.step.week', 'shared.runDays'],
  setupFitness: ['setup.step.fitness', 'setup.fitness', 'shared.resultField'],
  setupRunWalk: ['setup.step.runWalk', 'setup.runWalk'],
  setupStart: [
    'setup.step.start',
    'setup.start',
    'setup.problem',
    'setup.startProblem',
    'setup.nextPlanProblem',
  ],
  setupStrength: ['setup.step.strength', 'setup.strength'],
  setupStyle: ['setup.step.style', 'shared.style'],
  setupPreview: ['setup.step.preview', 'setup.preview', 'setup.builtFrom'],
  buttons: ['shared', 'shell.tabs', 'shell.dismiss'],
  today: [
    'plan.today',
    'plan.rest',
    'plan.header',
    'shared.raceCountdown',
    'shared.nearDayTitle',
    'shared.weekdayTitle',
  ],
  suggestions: ['adjust.suggestion'],
  sessionNames: ['runName', 'sessionName', 'tuneUpName', 'shared.unplannedRun'],
  workout: ['plan.session', 'stepName', 'effortName', 'shared.stepGroup', 'plan.climb'],
  reasons: ['reason'],
  exercises: ['exercise'],
  activities: ['activityName', 'activityNoun'],
  plan: ['plan', 'phaseName', 'shared.planName'],
  pastPlans: ['plan.past'],
  spoken: [
    'plan.session.dayLabel',
    'plan.session.rowLabel',
    'plan.session.effortShape',
    'plan.session.strengthShape',
    'plan.overview.week',
    'plan.overview.phase',
    'plan.week.days',
    'progress.volume.label',
    'progress.run.heartRate.chart',
    'progress.fitness.trend',
    'progress.paceCheck.chart',
    'progress.paceCheck.session',
  ],
  changePlan: ['adjust'],
  changeSession: [
    'adjust.sessionTitle',
    'adjust.sessionOption',
    'adjust.move',
    'adjust.shorten',
    'adjust.heat',
  ],
  log: ['adjust.log', 'shared.skipReasonTitle'],
  proposal: ['adjust.proposal', 'warnings', 'shared.previewChange'],
  changes: ['change', 'plan.changes'],
  problems: ['problem'],
  activity: ['progress'],
  records: ['progress.records'],
  run: ['progress.run', 'sourceName'],
  fitness: ['progress.fitness'],
  paceCheck: ['progress.paceCheck'],
  settings: ['settings'],
  zones: ['settings.zones'],
  health: ['health'],
  notifications: ['health.notification'],
  watch: ['watch'],
  watchSteps: ['watchStep', 'watchLimit'],
  data: ['data.exports', 'data.notice', 'data.otherVersion'],
  restore: ['data.restore'],
  remove: ['data.remove'],
  server: ['data.server', 'data.changeName'],
  error: ['shell.error', 'shell.errorOnServer'],
  formats: ['format'],
  // Last, so that no other row gets a new number
  outside: ['shell.start', 'calendar.purpose', 'health.purpose', 'health.notification.missedRuns'],
  serverSignIn: ['server'],
  serverConnect: ['server.connect'],
  serverAccount: ['server.account'],
  assistant: ['coach'],
  demo: ['demo'],
  calendar: ['calendar'],
  garmin: ['garmin'],
} as const satisfies Record<string, readonly string[]>;

export type SectionId = keyof typeof SECTIONS;

// A row the translator was least sure of
type Unsure = {
  readonly entry: string;
  readonly english?: string; // which text of the entry, where it holds several
  readonly or: string; // another way to say it
  readonly note?: string;
};

// What a language adds to its review list
export type ReviewWords = {
  readonly title: string;
  readonly intro: readonly string[];
  readonly contents: string;
  readonly firstTitle: string;
  readonly firstIntro: string;
  readonly or: string; // before the other way to say it
  readonly sections: Readonly<Record<SectionId, string>>;
  // In the order to show them. Take a row out once it is settled
  readonly unsure: readonly Unsure[];
};

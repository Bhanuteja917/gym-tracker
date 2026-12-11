// Mirrors internal/app/types.go. JSON field names are the contract.

export type LoaderKind = "barbell" | "smith" | "pin" | "cable" | "dumbbell" | "bodyweight" | "dial";

export type Gym = {
  barKg: number;
  smithBarKg: number;
  plates: number[];
  dumbbells: number[];
  pinStep: number;
  pinCount: number;
  pinAddon: number;
  cableStep: number;
  cableCount: number;
};

/** restSets / restExercises: rest timer defaults in seconds (may be missing from an old cache). */
export type Profile = { unit: "kg" | "lb"; weekStarts: number; timezone: string; gym: Gym; restSets?: number; restExercises?: number };

export const DEFAULT_REST = { sets: 60, exercises: 120 };

export type LoaderConfig = {
  barKg?: number;
  step?: number;
  count?: number;
  attachment?: "d" | "rope" | "bar" | "v";
  pair?: boolean; // cable: two stacks (fly); dumbbell default is a pair
  single?: boolean; // dumbbell: one at a time (one-arm row, goblet squat)
};

export type Exercise = {
  id: string;
  name: string;
  own: boolean;
  loader: LoaderKind;
  loaderConfig: LoaderConfig;
  primaryMuscles: string[];
  secondaryMuscles: string[];
  videoUrl: string | null;
  notes: string | null;
};

export type PlanItem = {
  exerciseId: string;
  targetSets: number;
  repMin: number | null;
  repMax: number | null;
  targetWeight: number | null;
  restSeconds: number | null;
  notes: string | null;
};

export type PlanDay = { id: string; weekday: number; title: string; items: PlanItem[] };
export type Plan = { days: PlanDay[] };

export type Workout = {
  id: string;
  planDayId: string | null;
  title: string | null;
  day: string; // YYYY-MM-DD, local
  startedAt: string;
  endedAt: string | null;
  notes: string | null;
  deletedAt: string | null;
  updatedAt: string;
};

export type SetKind = "warmup" | "working" | "drop" | "failure";

export type LoggedSet = {
  id: string;
  workoutId: string;
  exerciseId: string;
  position: number;
  kind: SetKind;
  weight: number | null;
  reps: number | null;
  rpe: number | null;
  doneAt: string | null;
  deletedAt: string | null;
  detail: Record<string, unknown> | null;
  updatedAt: string;
};

export type Bodyweight = { day: string; weight: number };

export type User = { id: string; name: string; email: string };

export type Data = {
  user: User;
  profile: Profile;
  exercises: Exercise[];
  plan: Plan;
  workouts: Workout[];
  sets: LoggedSet[];
  bodyweight: Bodyweight[];
  serverTime: string;
};

export type ExercisePref = {
  exerciseId: string;
  videoUrl: string | null;
  loader: LoaderKind | null;
  loaderConfig: LoaderConfig | null;
  notes: string | null;
};

export type OwnExercise = {
  id: string;
  name: string;
  loader: LoaderKind;
  loaderConfig: LoaderConfig;
  primaryMuscles: string[];
  secondaryMuscles: string[];
  videoUrl: string | null;
  notes: string | null;
  archived: boolean;
};

export type SyncRequest = {
  profile?: { gym?: Gym; unit?: string; timezone?: string; restSets?: number; restExercises?: number };
  exercises?: OwnExercise[];
  prefs?: ExercisePref[];
  plan?: Plan;
  workouts?: Workout[];
  sets?: LoggedSet[];
  bodyweight?: Bodyweight[];
};

export type SyncResult = { applied: number; rejected: { kind: string; id: string; error: string }[] };

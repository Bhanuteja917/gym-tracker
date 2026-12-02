'use client';

import { ListSkeleton } from '@/components/list-skeleton';
import { PageHeader } from '@/components/page-header';
import { WorkoutEditor } from '@/components/workout/workout-editor';
import { useLocalQuery } from '@/local/provider';
import { getLastPerformances, getSettings, getWorkoutDetail, listExercises } from '@/local/queries';
import { formatItemTarget, matchPlanDay } from '@/lib/plan-doc';
import { AppLink } from '@/local/router';
import { WEEKDAYS, weekdayOf } from '@/lib/plan';

export function WorkoutScreen({ id }: { id: string }) {
  const workout = useLocalQuery((db) => getWorkoutDetail(db, id), [id]);
  const exerciseIds = workout?.exercises.map((e) => e.exercise.id) ?? [];
  const lastTime = useLocalQuery((db) => getLastPerformances(db, exerciseIds, id), [id, exerciseIds.join()]);
  const settings = useLocalQuery(getSettings, []);
  // The plan day this workout followed, when it was started from the plan.
  const planId = workout?.planId ?? null;
  const planDay = useLocalQuery(
    async (db) => {
      if (!planId) return null;
      const plan = await db.plans.get(planId);
      return { plan, day: plan?.days.find((d) => d.id === workout?.planDayId) ?? null };
    },
    [planId, workout?.planDayId],
  );
  const exercises = useLocalQuery(listExercises, []);

  if (workout === null) {
    return (
      <>
        <PageHeader title="Workout not found" />
        <p className="text-muted-foreground text-sm">
          It may have been deleted on another device.{' '}
          <AppLink href="/" className="underline">
            Back to Workout
          </AppLink>
        </p>
      </>
    );
  }
  if (!workout || !lastTime || !settings || !exercises || planDay === undefined) return <ListSkeleton rows={2} className="mt-16 h-48" />;
  // Targets and title from the plan day it followed. A workout that didn't record
  // one gets the plan day its exercises match (a swapped day, or one logged before
  // plans were rows), else the plan's day for its weekday while it's still empty.
  const weekday = weekdayOf(workout.startedAt);
  const followed = planDay?.day ?? null;
  const weekdayDay = settings.weeklyPlan[weekday];
  const doneIds = workout.exercises.map((e) => e.exercise.id);
  const day = followed
    ? { title: followed.title, items: followed.items.map((i) => ({ exerciseId: i.exerciseId, sets: i.sets, reps: formatItemTarget(i) })) }
    : doneIds.length === 0
      ? weekdayDay
      : (matchPlanDay(WEEKDAYS.map((d) => settings.weeklyPlan[d]), doneIds, weekdayDay) ?? { title: '', items: [] });
  const targets = Object.fromEntries(day.items.map((i) => [i.exerciseId, i]));
  return (
    <WorkoutEditor
      workout={workout}
      lastTime={lastTime}
      defaultUnit={settings.defaultUnit}
      targets={targets}
      exercises={exercises.filter((e) => !e.archived)}
      weekday={weekday}
      dayTitle={day.items.length > 0 && day.title ? day.title : 'Workout'}
    />
  );
}

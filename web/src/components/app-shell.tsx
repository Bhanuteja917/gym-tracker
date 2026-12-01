'use client';

import { CloudOff, Hourglass, LogOut, RefreshCw } from 'lucide-react';
import { useEffect, useState } from 'react';

import { ListSkeleton } from '@/components/list-skeleton';
import { SyncStatus } from '@/components/sync-status';
import { TabBar } from '@/components/tab-bar';
import { Logo } from '@/components/logo';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { authClient } from '@/lib/auth-client';
import { cn } from '@/lib/utils';
import { LocalDataProvider, useBoot } from '@/local/provider';
import { useLocation } from '@/local/router';
import { ExerciseScreen } from '@/screens/exercise-screen';
import { ExercisesScreen } from '@/screens/exercises-screen';
import { GoalScreen } from '@/screens/goal-screen';
import { HistoryScreen } from '@/screens/history-screen';
import { HomeScreen } from '@/screens/home-screen';
import { PlanBuilderScreen } from '@/screens/plan-builder-screen';
import { PlanDayScreen } from '@/screens/plan-day-screen';
import { PlanScreen } from '@/screens/plan-screen';
import { PlanTemplateScreen } from '@/screens/plan-template-screen';
import { ProgressScreen } from '@/screens/progress-screen';
import { SettingsScreen } from '@/screens/settings/settings-screen';
import { AdminScreen } from '@/screens/admin-screen';
import { WorkoutScreen } from '@/screens/workout-screen';

const TITLES: Record<string, string> = {
  '/': 'Today',
  '/workout': 'Workout',
  '/history': 'History',
  '/exercises': 'Exercises',
  '/exercise': 'Exercise',
  '/plan': 'Plan',
  '/plan/day': 'Plan',
  '/plan/template': 'Template',
  '/plan/new': 'Plan',
  '/progress': 'Progress',
  '/progress/new': 'Goal',
  '/settings': 'Settings',
  '/admin': 'Waitlist',
};

/** The signed-in app: screens chosen from the URL, data from the on-device database. */
export function AppShell() {
  return (
    <LocalDataProvider>
      <Shell />
    </LocalDataProvider>
  );
}

function Shell() {
  const location = useLocation();
  const { state, retry } = useBoot();
  const pathname = location?.pathname ?? null;

  useEffect(() => {
    if (pathname) document.title = `${TITLES[pathname] ?? 'SetStack'} · SetStack`;
  }, [pathname]);

  let content;
  if (!location || state.status === 'loading') {
    content = <ListSkeleton rows={3} className="mt-16 h-24" />;
  } else if (state.status === 'offline') {
    content = (
      <Notice
        title="You’re offline"
        text="Connect to the internet once to sign in and download your workouts. After that, the app works without a connection."
        onRetry={retry}
      />
    );
  } else if (state.status === 'waitlisted') {
    return <Waitlisted position={state.position} onRetry={retry} />;
  } else if (state.status === 'error') {
    content = <Notice title="Couldn’t load your data" text="The server didn’t respond. Try again in a moment." onRetry={retry} />;
  } else {
    content = <Screen pathname={location.pathname} params={location.params} />;
  }

  return (
    <>
      {state.status === 'ready' && <SyncStatus />}
      <main
        className={cn(
          'mx-auto w-full max-w-lg flex-1 px-4 pt-[env(safe-area-inset-top)]',
          pathname === '/workout' ? 'pb-[calc(env(safe-area-inset-bottom)+1.5rem)]' : 'pb-[calc(env(safe-area-inset-bottom)+5rem)]',
        )}
      >
        {content}
      </main>
      {/* The workout screen is a focus mode with its own way back; no tabs to mis-tap mid-set. */}
      {pathname !== '/workout' && <TabBar pathname={pathname} />}
    </>
  );
}

function Screen({ pathname, params }: { pathname: string; params: URLSearchParams }) {
  const id = params.get('id') ?? '';
  switch (pathname) {
    case '/':
      return <HomeScreen />;
    case '/workout':
      return <WorkoutScreen key={id} id={id} />;
    case '/history':
      return <HistoryScreen />;
    case '/exercises':
      return <ExercisesScreen muscle={params.get('muscle')} showArchived={params.get('archived') === '1'} />;
    case '/exercise':
      return <ExerciseScreen key={id} id={id} />;
    case '/plan':
      return <PlanScreen />;
    case '/plan/day':
      return (
        <PlanDayScreen
          key={`${params.get('template')}-${params.get('day')}`}
          day={params.get('day') ?? ''}
          templateId={params.get('template') ?? undefined}
        />
      );
    case '/plan/template':
      return <PlanTemplateScreen key={id} id={id} />;
    case '/plan/new':
      return <PlanBuilderScreen key={id} id={id} />;
    case '/progress':
      return <ProgressScreen />;
    case '/progress/new':
      return <GoalScreen key={id} id={id} />;
    case '/settings':
      return <SettingsScreen />;
    case '/admin':
      return <AdminScreen />;
    default:
      return <Notice title="Page not found" text="This page doesn’t exist." />;
  }
}

function Notice({ title, text, onRetry }: { title: string; text: string; onRetry?: () => void }) {
  return (
    <div className="flex flex-col items-center gap-3 px-4 pt-24 text-center">
      <CloudOff className="text-muted-foreground size-10" />
      <h1 className="text-xl font-semibold">{title}</h1>
      <p className="text-muted-foreground text-sm">{text}</p>
      {onRetry && (
        <Button onClick={onRetry}>
          <RefreshCw /> Try again
        </Button>
      )}
    </div>
  );
}

/** Signed up after the cap was reached: no app yet, just their place in line. */
function Waitlisted({ position, onRetry }: { position: number | null; onRetry: () => void }) {
  const [signingOut, setSigningOut] = useState(false);

  async function signOut() {
    setSigningOut(true);
    await authClient.signOut().catch(() => undefined);
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
    window.location.assign('/sign-in');
  }

  return (
    <main className="mx-auto flex w-full max-w-sm flex-1 flex-col items-center justify-center gap-5 px-6 pt-[env(safe-area-inset-top)] pb-[calc(env(safe-area-inset-bottom)+2rem)] text-center">
      <Logo className="size-14" />
      <div className="bg-card flex size-14 items-center justify-center rounded-full border">
        <Hourglass className="text-primary size-6" />
      </div>
      <div className="space-y-2">
        <h1 className="text-3xl font-bold tracking-tight">You’re on the waitlist</h1>
        {position !== null && (
          <p className="font-heading text-primary text-5xl font-bold tabular-nums">#{position}</p>
        )}
        <p className="text-muted-foreground text-sm">
          SetStack is letting people in a few at a time. Your account is saved; once you’re let in, sign in and start
          logging.
        </p>
      </div>
      <div className="flex w-full flex-col gap-2">
        <Button size="lg" className="font-heading h-12 rounded-[14px] text-base font-bold" onClick={onRetry}>
          <RefreshCw /> Check again
        </Button>
        <Button variant="ghost" onClick={() => void signOut()} disabled={signingOut}>
          {signingOut ? <Spinner /> : <LogOut />} Sign out
        </Button>
      </div>
    </main>
  );
}

import { migrate } from './migrate';

/** Vercel has no start-up step, so the live build applies the database changes. Preview builds never touch the database. */
if (process.env.VERCEL_ENV === 'production') {
  migrate().catch((e) => {
    console.error(`Database changes failed: ${e.message}`);
    process.exit(1);
  });
} else {
  console.log('Not the live build: database left as it is.');
}

import { BookOpen, CalendarRange, Package } from 'lucide-react';
import { useKitchen } from '../context/KitchenContext';
import { GoogleSignInButton } from './GoogleSignInButton';

export function AuthGate() {
  const { loginWithGoogle, authError } = useKitchen();

  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
  const isIos = /iPhone|iPad|iPod/i.test(ua);
  const isInAppBrowser =
    /FBAN|FBAV|Instagram|Line\/|MicroMessenger|Twitter|Snapchat|LinkedInApp|Slack|Discord|WhatsApp/i.test(
      ua
    ) ||
    (isIos && !/Safari/i.test(ua) && !/CriOS|FxiOS|EdgiOS/i.test(ua));

  const hasJoinParam =
    typeof window !== 'undefined' &&
    Boolean(new URLSearchParams(window.location.search).get('join'));

  return (
    <div className="min-h-screen bg-[#F7F8F7] text-slate-900 flex flex-col">
      <header className="border-b border-slate-200 bg-white">
        <div className="max-w-6xl mx-auto px-6 py-4 flex items-center justify-between gap-8">
          <span className="font-display text-xl font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0">
            Shelf &amp; Skillet
          </span>
          <GoogleSignInButton onClick={() => void loginWithGoogle()} />
        </div>
      </header>

      <main className="flex-1 max-w-6xl mx-auto w-full px-6 py-14 grid grid-cols-1 lg:grid-cols-12 gap-12 items-center">
        <div className="lg:col-span-6 space-y-6">
          <p className="text-sm font-medium text-emerald-800">
            Personal &amp; Family Kitchen Inventory &amp; Meal Planning
          </p>
          <h1 className="font-display text-4xl sm:text-5xl font-bold tracking-tight text-slate-900 leading-[1.1] text-balance">
            Cook from what is already in your pantry and freezer.
          </h1>
          <p className="text-base text-slate-600 leading-relaxed max-w-xl">
            Keep a structured record of your favorite seasonal recipes,
            track pantry, fridge, and freezer stock in real time, and generate balanced weekly meal
            plans tailored to the season, protein variety, and ingredients on hand.
          </p>

          {hasJoinParam && (
            <div className="p-3.5 bg-emerald-50 border border-emerald-200 rounded-lg text-xs sm:text-sm text-emerald-950">
              <span className="font-semibold">Household invite detected:</span> Sign in with
              your Google account below to accept your family kitchen invite.
            </div>
          )}

          {isInAppBrowser && (
            <div className="p-3 bg-amber-50 border border-amber-200 rounded-lg text-xs sm:text-sm text-amber-900">
              It looks like you opened this link inside an app&apos;s built-in browser.
              Tap the share or browser icon to open this page directly in{' '}
              <span className="font-semibold">Safari</span> or{' '}
              <span className="font-semibold">Chrome</span> before signing in.
            </div>
          )}

          {authError && (
            <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-sm text-red-800">
              {authError}
            </div>
          )}

          <div className="pt-2 space-y-2.5">
            <div className="flex flex-wrap items-center gap-4">
              <GoogleSignInButton
                label="Sign in with Google"
                onClick={() => void loginWithGoogle()}
              />
              <span className="text-xs text-slate-500">
                Synced privately to your Google account
              </span>
            </div>
            {isIos && !isInAppBrowser && (
              <p className="text-xs text-slate-500 leading-relaxed max-w-lg">
                On iPhone/iPad: use standard <span className="font-medium text-slate-700">Safari</span> (not Private Browsing) and make sure <span className="font-medium text-slate-700">Prevent Cross-Site Tracking</span> is off in Settings &rarr; Safari if Google sign-in reports missing session state.
              </p>
            )}
          </div>

          <div className="pt-8 border-t border-slate-200 grid grid-cols-1 sm:grid-cols-3 gap-6">
            <div className="space-y-1.5">
              <div className="flex items-center gap-2 text-slate-900 font-semibold text-sm">
                <BookOpen className="w-4 h-4 text-emerald-800" />
                Seasonal Recipes
              </div>
              <p className="text-xs text-slate-600 leading-relaxed">
                Save favorite recipes tagged by season alongside your everyday go-to dishes.
              </p>
            </div>
            <div className="space-y-1.5">
              <div className="flex items-center gap-2 text-slate-900 font-semibold text-sm">
                <Package className="w-4 h-4 text-emerald-800" />
                Pantry &amp; Freezer
              </div>
              <p className="text-xs text-slate-600 leading-relaxed">
                Monitor dry goods, frozen proteins, and fridge produce with expiry dates.
              </p>
            </div>
            <div className="space-y-1.5">
              <div className="flex items-center gap-2 text-slate-900 font-semibold text-sm">
                <CalendarRange className="w-4 h-4 text-emerald-800" />
                Criteria Randomizer
              </div>
              <p className="text-xs text-slate-600 leading-relaxed">
                Randomize your week by pantry stock, current season, and protein variety.
              </p>
            </div>
          </div>
        </div>

        <div className="lg:col-span-6 grid grid-cols-2 gap-4">
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <img
              src="/src/assets/images/recipe_roast_salmon_1796054205620.jpg"
              alt="Crispy skillet salmon with asparagus"
              referrerPolicy="no-referrer"
              className="w-full aspect-[4/3] object-cover"
            />
            <div className="p-3.5">
              <p className="text-sm font-semibold text-slate-900 truncate">
                Crispy Skillet Salmon
              </p>
              <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                25 min · 6/6 in pantry &amp; freezer
              </p>
            </div>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <img
              src="/src/assets/images/recipe_tomato_pasta_1796054206290.jpg"
              alt="Rigatoni al pomodoro with parmesan"
              referrerPolicy="no-referrer"
              className="w-full aspect-[4/3] object-cover"
            />
            <div className="p-3.5">
              <p className="text-sm font-semibold text-slate-900 truncate">
                Rigatoni al Pomodoro
              </p>
              <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                35 min · Vegetarian · Pantry staple
              </p>
            </div>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <img
              src="/src/assets/images/recipe_miso_bowl_1796054206014.jpg"
              alt="Sesame broccoli and egg rice bowl"
              referrerPolicy="no-referrer"
              className="w-full aspect-[4/3] object-cover"
            />
            <div className="p-3.5">
              <p className="text-sm font-semibold text-slate-900 truncate">
                Sesame Broccoli Rice Bowl
              </p>
              <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                Spring, Fall · 20 min
              </p>
            </div>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <img
              src="/src/assets/images/recipe_herb_chicken_1796054206162.jpg"
              alt="Herb roasted chicken thighs and potatoes"
              referrerPolicy="no-referrer"
              className="w-full aspect-[4/3] object-cover"
            />
            <div className="p-3.5">
              <p className="text-sm font-semibold text-slate-900 truncate">
                Herb Chicken &amp; Potatoes
              </p>
              <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                50 min · Freezer thighs ready
              </p>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}

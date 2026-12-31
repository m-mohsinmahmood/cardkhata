import { inject } from '@angular/core';
import { Router } from '@angular/router';
import type { CanActivateFn, Routes } from '@angular/router';

import { AppStore, SETTING } from './services/app-store.service';

/**
 * Setup runs once. After that it only opens from Settings → "Fix in setup"
 * (`?fix=1`); any other way there (an old history entry, a stray link) goes Home.
 */
const setupOnce: CanActivateFn = async (route) => {
  if (route.queryParamMap.get('fix') === '1') {
    return true;
  }
  // inject() only works before the first await.
  const store = inject(AppStore);
  const router = inject(Router);
  const done = (await store.repo.getSetting(SETTING.onboarded)) === '1';
  return done ? router.parseUrl('/home') : true;
};

export const routes: Routes = [
  { path: '', redirectTo: 'home', pathMatch: 'full' },
  { path: 'home', loadComponent: () => import('./pages/home.page').then((m) => m.HomePage) },
  { path: 'pending', loadComponent: () => import('./pages/pending.page').then((m) => m.PendingPage) },
  { path: 'review', loadComponent: () => import('./pages/review.page').then((m) => m.ReviewPage) },
  { path: 'settings', loadComponent: () => import('./pages/settings.page').then((m) => m.SettingsPage) },
  { path: 'account', loadComponent: () => import('./pages/account.page').then((m) => m.AccountPage) },
  { path: 'card/:id', loadComponent: () => import('./pages/card-detail.page').then((m) => m.CardDetailPage) },
  { path: 'card-edit/:id', loadComponent: () => import('./pages/card-edit.page').then((m) => m.CardEditPage) },
  { path: 'txn/:id', loadComponent: () => import('./pages/txn-detail.page').then((m) => m.TxnDetailPage) },
  { path: 'txn-edit/:id', loadComponent: () => import('./pages/txn-edit.page').then((m) => m.TxnEditPage) },
  {
    path: 'cycle-complete/:cardId',
    loadComponent: () => import('./pages/cycle-complete.page').then((m) => m.CycleCompletePage),
  },
  {
    path: 'onboarding',
    canActivate: [setupOnce],
    loadComponent: () => import('./pages/onboarding.page').then((m) => m.OnboardingPage),
  },
  { path: '**', redirectTo: 'home' },
];

import type { Routes } from '@angular/router';

export const routes: Routes = [
  { path: '', redirectTo: 'home', pathMatch: 'full' },
  { path: 'home', loadComponent: () => import('./pages/home.page').then((m) => m.HomePage) },
  { path: 'pending', loadComponent: () => import('./pages/pending.page').then((m) => m.PendingPage) },
  { path: 'review', loadComponent: () => import('./pages/review.page').then((m) => m.ReviewPage) },
  { path: 'settings', loadComponent: () => import('./pages/settings.page').then((m) => m.SettingsPage) },
  { path: 'card/:id', loadComponent: () => import('./pages/card-detail.page').then((m) => m.CardDetailPage) },
  { path: 'card-edit/:id', loadComponent: () => import('./pages/card-edit.page').then((m) => m.CardEditPage) },
  { path: 'txn/:id', loadComponent: () => import('./pages/txn-detail.page').then((m) => m.TxnDetailPage) },
  { path: 'txn-edit/:id', loadComponent: () => import('./pages/txn-edit.page').then((m) => m.TxnEditPage) },
  {
    path: 'cycle-complete/:cardId',
    loadComponent: () => import('./pages/cycle-complete.page').then((m) => m.CycleCompletePage),
  },
  { path: 'onboarding', loadComponent: () => import('./pages/onboarding.page').then((m) => m.OnboardingPage) },
  { path: '**', redirectTo: 'home' },
];

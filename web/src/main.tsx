import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { Account } from './app/Account'
import { Analytics } from './app/Analytics'
import { AppLayout } from './app/AppLayout'
import { CreateGroup } from './app/CreateGroup'
import { Activity } from './app/Activity'
import { Logs } from './app/Logs'
import { FunctionDetail } from './app/FunctionDetail'
import { GroupDetail } from './app/GroupDetail'
import { Groups } from './app/Groups'
import { Onboarding } from './app/Onboarding'
import { Platforms } from './app/Platforms'
import './index.css'
import { SessionProvider } from './lib/session'
import { Landing } from './site/Landing'
import { Docs, NotFound, Pricing, Security, Status } from './site/Pages'
import { ResourcePost, Resources } from './site/Resources'
import { SignIn } from './site/SignIn'
import { SiteLayout } from './site/SiteLayout'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <SessionProvider>
      <BrowserRouter>
        <Routes>
          <Route path="signin" element={<SignIn mode="signin" />} />
          <Route path="signup" element={<SignIn mode="signup" />} />
          <Route path="onboarding" element={<Onboarding />} />
          <Route element={<SiteLayout />}>
            <Route index element={<Landing />} />
            <Route path="pricing" element={<Pricing />} />
            <Route path="docs" element={<Docs />} />
            <Route path="security" element={<Security />} />
            <Route path="status" element={<Status />} />
            <Route path="resources" element={<Resources />} />
            <Route path="resources/:slug" element={<ResourcePost />} />
            <Route path="*" element={<NotFound />} />
          </Route>
          <Route path="app" element={<AppLayout />}>
            <Route index element={<Navigate to="groups" replace />} />
            <Route path="analytics" element={<Analytics />} />
            <Route path="groups" element={<Groups />} />
            <Route path="groups/new" element={<CreateGroup />} />
            <Route path="groups/:id" element={<GroupDetail />} />
            <Route path="groups/:groupId/functions/:functionId" element={<FunctionDetail />} />
            <Route path="platforms" element={<Platforms />} />
            <Route path="account" element={<Account />} />
            <Route path="activity" element={<Activity />} />
            <Route path="logs" element={<Logs />} />
          </Route>
        </Routes>
      </BrowserRouter>
    </SessionProvider>
  </StrictMode>,
)

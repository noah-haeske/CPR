import { lazy, Suspense } from 'react'

// `?join=CODE` (one trainee screen) or `?teach` (class mode) opens the instructor's phone remote.
const params = new URLSearchParams(location.search)
const isRemote = params.has('join') || params.has('teach')
const Page = lazy(() => (isRemote ? import('./remote/RemoteApp.tsx') : import('./App.tsx')))

export default function Root() {
  return (
    <Suspense fallback={null}>
      <Page />
    </Suspense>
  )
}

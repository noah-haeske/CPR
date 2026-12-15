import { lazy, Suspense } from 'react'

// `?join=CODE` opens the instructor's phone remote instead of the simulator.
const isRemote = new URLSearchParams(location.search).has('join')
const Page = lazy(() => (isRemote ? import('./remote/RemoteApp.tsx') : import('./App.tsx')))

export default function Root() {
  return (
    <Suspense fallback={null}>
      <Page />
    </Suspense>
  )
}

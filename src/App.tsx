import { lazy, Suspense } from 'react'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import Landing from './pages/Landing.jsx'
import AuthGuard from './components/AuthGuard.jsx'
import AdminGuard from './components/AdminGuard.jsx'
import BetaGuard from './components/BetaGuard.jsx'
import AppLayout from './components/shell/AppLayout.jsx'
import { DatasetProvider } from './context/DatasetContext.jsx'
import { ShareGate, ShareProvider } from './context/ShareContext.jsx'
import { EventProvider } from './context/EventContext.jsx'
import EventNotifier from './components/event/EventNotifier.jsx'
import ReplyNotifier from './components/site/ReplyNotifier.jsx'
import './App.css'
import './styles/ui.css'

// ページはそれぞれ必要になったときに読み込む（最初に開くページを軽くするため。トップページだけはすぐ出す）
const Account = lazy(() => import('./pages/Account.jsx'))
const Admin = lazy(() => import('./pages/Admin.jsx'))
const Datasets = lazy(() => import('./pages/Datasets.jsx'))
const Fleet = lazy(() => import('./pages/Fleet.jsx'))
const DisplaySettings = lazy(() => import('./pages/DisplaySettings.jsx'))
const RosterAuto = lazy(() => import('./pages/RosterAuto.jsx'))
const Diagram = lazy(() => import('./pages/Diagram.jsx'))
const Home = lazy(() => import('./pages/Home.jsx'))
const Lines = lazy(() => import('./pages/Lines.jsx'))
const Login = lazy(() => import('./pages/login.jsx'))
const Staff = lazy(() => import('./pages/Staff.jsx'))
const StaffRoster = lazy(() => import('./pages/StaffRoster.jsx'))
const StaffOperation = lazy(() => import('./pages/StaffOperation.jsx'))
const Roster = lazy(() => import('./pages/Roster.jsx'))
const Timetable = lazy(() => import('./pages/Timetable.jsx'))
const DepartureBoard = lazy(() => import('./pages/DepartureBoard.jsx'))
const Trains = lazy(() => import('./pages/trains.jsx'))
const Upload = lazy(() => import('./pages/upload.jsx'))
const SharedDataset = lazy(() => import('./pages/SharedDataset.jsx'))
const Privacy = lazy(() => import('./pages/Privacy.jsx'))
const CrewRouteGenerator = lazy(() => import('./pages/CrewRouteGenerator.jsx'))
const CouplingExperiment = lazy(() => import('./pages/CouplingExperiment.jsx'))
const Events = lazy(() => import('./pages/Events.jsx'))
const EventHome = lazy(() => import('./pages/EventHome.jsx'))
const EventCrew = lazy(() => import('./pages/EventCrew.jsx'))
const EventDispatch = lazy(() => import('./pages/EventDispatch.jsx'))
const EventTid = lazy(() => import('./pages/EventTid.jsx'))
const Terms = lazy(() => import('./pages/Terms.jsx'))
const Contact = lazy(() => import('./pages/site/Contact.jsx'))
const Updates = lazy(() => import('./pages/site/Updates.jsx'))
const Tools = lazy(() => import('./pages/tools/Tools.jsx'))
const TrActis = lazy(() => import('./pages/tools/TrActis.jsx'))
const TractisDev = lazy(() => import('./pages/dev/TractisDev.jsx'))

// 共有ダイヤと運転会で共通の、閲覧だけのページ
const SHARED_PAGES = [
  ['trains', <Trains />],
  ['timetable', <Timetable />],
  ['board', <DepartureBoard />],
  ['lines', <Lines />],
  ['diagram', <Diagram />],
  ['staff', <StaffRoster />],
  ['staff/:trainId', <Staff />],
] as const

const sharedPageRoutes = (base: string) => SHARED_PAGES.map(([path, element]) => (
  <Route key={`${base}/${path}`} path={`${base}/${path}`} element={<ShareGate>{element}</ShareGate>} />
))

function App() {
  return (
    <DatasetProvider>
      <BrowserRouter>
        <ShareProvider>
        <EventProvider>
        <AppLayout>
              <Suspense fallback={<div className="ax-page-loading">読み込み中…</div>}>
              <Routes>
                <Route path="/privacy" element={<Privacy />} />
                <Route path="/terms" element={<Terms />} />
                <Route path="/contact" element={<Contact />} />
                <Route path="/updates" element={<Updates />} />
                <Route path="/tools" element={<Tools />} />
                <Route path="/tools/tractis" element={<TrActis />} />
                {/* 共有ダイヤ: ログインなしで閲覧系のページを共有ダイヤのまま行き来できる。書き換える機能は置かない */}
                <Route path="/share/:shareId" element={<ShareGate><SharedDataset /></ShareGate>} />
                {sharedPageRoutes('/share/:shareId')}
                {/* 運転会: 開催用に写したダイヤを、共有ダイヤと同じページで見る（ログインなしでも見学できる） */}
                <Route path="/event/:eventId" element={<ShareGate><EventHome /></ShareGate>} />
                {/* 当日の画面: 乗務員（自分の行路）と指令（主催者・指名された指令） */}
                <Route path="/event/:eventId/crew" element={<ShareGate><EventCrew /></ShareGate>} />
                <Route path="/event/:eventId/tid" element={<ShareGate><EventTid /></ShareGate>} />
                <Route path="/event/:eventId/dispatch" element={<ShareGate><EventDispatch /></ShareGate>} />
                {sharedPageRoutes('/event/:eventId')}
                <Route path="/events" element={<BetaGuard><Events /></BetaGuard>} />
                <Route path="/" element={<Landing />} />
                <Route path="/dashboard" element={<Home />} />
                <Route path="/login" element={<Login />} />
                <Route
                  path="/account"
                  element={
                    <AuthGuard>
                      <Account />
                    </AuthGuard>
                  }
                />
                <Route
                  path="/display-settings"
                  element={
                    <AuthGuard>
                      <DisplaySettings />
                    </AuthGuard>
                  }
                />
                <Route
                  path="/fleet"
                  element={
                    <AuthGuard>
                      <Fleet />
                    </AuthGuard>
                  }
                />
                <Route
                  path="/datasets"
                  element={
                    <AuthGuard>
                      <Datasets />
                    </AuthGuard>
                  }
                />
                <Route
                  path="/upload"
                  element={
                    <AuthGuard>
                      <Upload />
                    </AuthGuard>
                  }
                />
                <Route
                  path="/trains"
                  element={
                    <AuthGuard>
                      <Trains />
                    </AuthGuard>
                  }
                />
                <Route
                  path="/dev/crew-route"
                  element={
                    <AdminGuard>
                      <CrewRouteGenerator />
                    </AdminGuard>
                  }
                />
                {/* TrACTIS 本体（0.3 で一般公開。サインインなしで手元で作業でき、ACTIS へのアップロードだけサインインが要る） */}
                <Route path="/tractis" element={<TractisDev />} />
                <Route path="/dev/tractis" element={<Navigate to="/tractis" replace />} />
                <Route
                  path="/dev/coupling-experiment"
                  element={
                    <AdminGuard>
                      <CouplingExperiment />
                    </AdminGuard>
                  }
                />
                <Route
                  path="/roster/auto"
                  element={
                    <BetaGuard>
                      <RosterAuto />
                    </BetaGuard>
                  }
                />
                <Route
                  path="/roster"
                  element={
                    <AuthGuard>
                      <Roster />
                    </AuthGuard>
                  }
                />
                <Route
                  path="/staff"
                  element={
                    <AuthGuard>
                      <StaffRoster />
                    </AuthGuard>
                  }
                />
                <Route
                  path="/staff/train/:trainNo"
                  element={
                    <AuthGuard>
                      <Staff />
                    </AuthGuard>
                  }
                />
                <Route
                  path="/staff/:trainId"
                  element={
                    <AuthGuard>
                      <Staff />
                    </AuthGuard>
                  }
                />
                <Route
                  path="/staff/operation/:operationName"
                  element={
                    <AuthGuard>
                      <StaffOperation />
                    </AuthGuard>
                  }
                />
                <Route
                  path="/board"
                  element={<AuthGuard><DepartureBoard /></AuthGuard>}
                />
                <Route
                  path="/timetable"
                  element={
                    <AuthGuard>
                      <Timetable />
                    </AuthGuard>
                  }
                />
                <Route
                  path="/diagram"
                  element={
                    <AuthGuard>
                      <Diagram />
                    </AuthGuard>
                  }
                />
                <Route
                  path="/lines"
                  element={
                    <AuthGuard>
                      <Lines />
                    </AuthGuard>
                  }
                />
                <Route
                  path="/admin"
                  element={
                    <AuthGuard>
                      <Admin />
                    </AuthGuard>
                  }
                />
              </Routes>
              </Suspense>
        </AppLayout>
        </EventProvider>
        </ShareProvider>
        <div className="st-toasts">
          <EventNotifier />
          <ReplyNotifier />
        </div>
      </BrowserRouter>
    </DatasetProvider>
  )
}

export default App

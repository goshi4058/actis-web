import { lazy, Suspense } from 'react'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import Landing from './pages/Landing.jsx'
import AuthGuard from './components/AuthGuard.jsx'
import AdminGuard from './components/AdminGuard.jsx'
import BetaGuard from './components/BetaGuard.jsx'
import AppLayout from './components/shell/AppLayout.jsx'
import { DatasetProvider } from './context/DatasetContext.jsx'
import { ShareGate, ShareProvider } from './context/ShareContext.jsx'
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
const TestFirebase = lazy(() => import('./pages/TestFirebase.jsx'))
const Timetable = lazy(() => import('./pages/Timetable.jsx'))
const DepartureBoard = lazy(() => import('./pages/DepartureBoard.jsx'))
const Trains = lazy(() => import('./pages/trains.jsx'))
const Upload = lazy(() => import('./pages/upload.jsx'))
const SharedDataset = lazy(() => import('./pages/SharedDataset.jsx'))
const Privacy = lazy(() => import('./pages/Privacy.jsx'))
const CrewRouteGenerator = lazy(() => import('./pages/CrewRouteGenerator.jsx'))
const CouplingExperiment = lazy(() => import('./pages/CouplingExperiment.jsx'))
const Terms = lazy(() => import('./pages/Terms.jsx'))
const Contact = lazy(() => import('./pages/site/Contact.jsx'))
const Updates = lazy(() => import('./pages/site/Updates.jsx'))
const Tools = lazy(() => import('./pages/tools/Tools.jsx'))
const TrActis = lazy(() => import('./pages/tools/TrActis.jsx'))
const TractisDev = lazy(() => import('./pages/dev/TractisDev.jsx'))

function App() {
  return (
    <DatasetProvider>
      <BrowserRouter>
        <ShareProvider>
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
                <Route path="/share/:shareId/trains" element={<ShareGate><Trains /></ShareGate>} />
                <Route path="/share/:shareId/timetable" element={<ShareGate><Timetable /></ShareGate>} />
                <Route path="/share/:shareId/board" element={<ShareGate><DepartureBoard /></ShareGate>} />
                <Route path="/share/:shareId/lines" element={<ShareGate><Lines /></ShareGate>} />
                <Route path="/share/:shareId/diagram" element={<ShareGate><Diagram /></ShareGate>} />
                <Route path="/share/:shareId/staff" element={<ShareGate><StaffRoster /></ShareGate>} />
                <Route path="/share/:shareId/staff/:trainId" element={<ShareGate><Staff /></ShareGate>} />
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
                <Route
                  path="/test"
                  element={
                    <AuthGuard>
                      <TestFirebase />
                    </AuthGuard>
                  }
                />
              </Routes>
              </Suspense>
        </AppLayout>
        </ShareProvider>
        <ReplyNotifier />
      </BrowserRouter>
    </DatasetProvider>
  )
}

export default App

import { BrowserRouter, Route, Routes } from 'react-router-dom'
import Account from './pages/Account.jsx'
import Admin from './pages/Admin.jsx'
import Datasets from './pages/Datasets.jsx'
import Diagram from './pages/Diagram.jsx'
import Home from './pages/Home.jsx'
import Landing from './pages/Landing.jsx'
import Lines from './pages/Lines.jsx'
import Login from './pages/login.jsx'
import Staff from './pages/Staff.jsx'
import StaffRoster from './pages/StaffRoster.jsx'
import StaffOperation from './pages/StaffOperation.jsx'
import Roster from './pages/Roster.jsx'
import TestFirebase from './pages/TestFirebase.jsx'
import Timetable from './pages/Timetable.jsx'
import DepartureBoard from './pages/DepartureBoard.jsx'
import Trains from './pages/trains.jsx'
import Upload from './pages/upload.jsx'
import SharedDataset from './pages/SharedDataset.jsx'
import AuthGuard from './components/AuthGuard.jsx'
import AdminGuard from './components/AdminGuard.jsx'
import BetaGuard from './components/BetaGuard.jsx'
import AppLayout from './components/shell/AppLayout.jsx'
import { DatasetProvider } from './context/DatasetContext.jsx'
import { ShareGate, ShareProvider } from './context/ShareContext.jsx'
import Privacy from './pages/Privacy.jsx'
import CrewRouteGenerator from './pages/CrewRouteGenerator.jsx'
import CouplingExperiment from './pages/CouplingExperiment.jsx'
import Terms from './pages/Terms.jsx'
import Contact from './pages/site/Contact.jsx'
import Updates from './pages/site/Updates.jsx'
import ReplyNotifier from './components/site/ReplyNotifier.jsx'
import Tools from './pages/tools/Tools.jsx'
import TrActis from './pages/tools/TrActis.jsx'
import TractisDev from './pages/dev/TractisDev.jsx'
import './App.css'
import './styles/ui.css'

function App() {
  return (
    <DatasetProvider>
      <BrowserRouter>
        <ShareProvider>
        <AppLayout>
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
                <Route
                  path="/dev/tractis"
                  element={
                    <AdminGuard>
                      <TractisDev />
                    </AdminGuard>
                  }
                />
                <Route
                  path="/dev/coupling-experiment"
                  element={
                    <AdminGuard>
                      <CouplingExperiment />
                    </AdminGuard>
                  }
                />
                <Route
                  path="/roster"
                  element={
                    <BetaGuard>
                      <Roster />
                    </BetaGuard>
                  }
                />
                <Route
                  path="/staff"
                  element={
                    <BetaGuard>
                      <StaffRoster />
                    </BetaGuard>
                  }
                />
                <Route
                  path="/staff/train/:trainNo"
                  element={
                    <BetaGuard>
                      <Staff />
                    </BetaGuard>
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
                    <BetaGuard>
                      <StaffOperation />
                    </BetaGuard>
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
        </AppLayout>
        </ShareProvider>
        <ReplyNotifier />
      </BrowserRouter>
    </DatasetProvider>
  )
}

export default App

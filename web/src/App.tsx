import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { AuthProvider } from './context/AuthContext'
import { WebSocketProvider } from './context/WebSocketContext'
import { Navbar } from './components/Navbar'
import { Toaster } from './components/ui'
import { DashboardPage } from './pages/DashboardPage'
import { WarRoomPage } from './pages/WarRoomPage'

export default function App() {
  return (
    <AuthProvider>
      <WebSocketProvider>
        <BrowserRouter>
          <div className="flex min-h-full flex-col bg-zinc-950">
            <Navbar />
            <div className="flex-1">
              <Routes>
                <Route path="/" element={<DashboardPage />} />
                <Route path="/incidents/:id" element={<WarRoomPage />} />
                <Route path="*" element={<Navigate to="/" replace />} />
              </Routes>
            </div>
          </div>
          <Toaster />
        </BrowserRouter>
      </WebSocketProvider>
    </AuthProvider>
  )
}

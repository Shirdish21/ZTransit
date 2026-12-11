import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { TransitProvider } from './context/TransitContext';
import { Layout } from './components/Layout';
import { HomePage } from './pages/HomePage';
import { JourneyPlannerPage } from './pages/JourneyPlannerPage';
import { JourneyBusTrackingPage } from './pages/JourneyBusTrackingPage';
import { BusRoutesPage } from './pages/BusRoutesPage';
import { BusStopsPage } from './pages/BusStopsPage';
import { LiveTrackingPage } from './pages/LiveTrackingPage';
import { AssistantPage } from './pages/AssistantPage';
import { AboutStatusPage } from './pages/AboutStatusPage';

export default function App() {
  return (
    <TransitProvider>
      <BrowserRouter>
        <Layout>
          <Routes>
            <Route path="/" element={<HomePage />} />
            <Route path="/plan" element={<JourneyPlannerPage />} />
            <Route path="/plan/track" element={<JourneyBusTrackingPage />} />
            <Route path="/routes" element={<BusRoutesPage />} />
            <Route path="/stops" element={<BusStopsPage />} />
            <Route path="/live" element={<LiveTrackingPage />} />
            <Route path="/assistant" element={<AssistantPage />} />
            <Route path="/about" element={<AboutStatusPage />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </Layout>
      </BrowserRouter>
    </TransitProvider>
  );
}

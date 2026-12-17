import { lazy, Suspense } from "react";
import { Navigate, Route, Routes } from "react-router-dom";

const ExplorerPage = lazy(() =>
  import("./pages/ExplorerPage").then((module) => ({ default: module.ExplorerPage })),
);
const RankingsPage = lazy(() =>
  import("./pages/RankingsPage").then((module) => ({ default: module.RankingsPage })),
);
const ChangesPage = lazy(() =>
  import("./pages/ChangesPage").then((module) => ({ default: module.ChangesPage })),
);
const MethodPage = lazy(() =>
  import("./pages/MethodPage").then((module) => ({ default: module.MethodPage })),
);
const DataPage = lazy(() =>
  import("./pages/DataPage").then((module) => ({ default: module.DataPage })),
);

function Loading() {
  return (
    <div className="route-loading">
      <span />
      Loading Atlas…
    </div>
  );
}

export default function App() {
  return (
    <Suspense fallback={<Loading />}>
      <Routes>
        <Route path="/" element={<ExplorerPage />} />
        <Route path="/rankings" element={<RankingsPage />} />
        <Route path="/changes" element={<ChangesPage />} />
        <Route path="/method" element={<MethodPage />} />
        <Route path="/data" element={<DataPage />} />
        <Route path="/dashboard" element={<Navigate to="/changes" replace />} />
        <Route path="/explorer" element={<Navigate to="/" replace />} />
        <Route path="/explore" element={<Navigate to="/rankings" replace />} />
        <Route path="/landing" element={<Navigate to="/" replace />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Suspense>
  );
}

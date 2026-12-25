import React, { useState, useMemo, useEffect } from 'react';
import { flushSync } from 'react-dom';
import AuthPage from './components/AuthPage';
import SavedFilesPage from './components/SavedFilesPage';
import DatasetSelector from './components/DatasetSelector';
import { api } from './utils/api';
import Sidebar from './components/Sidebar';
import TopNavbar from './components/TopNavbar';
import UploadPage from './components/UploadPage';
import DataSourceSummary from './components/DataSourceSummary';
import InteractiveMap from './components/InteractiveMap';
import SummaryMetrics from './components/SummaryMetrics';
import AnalysisModules from './components/AnalysisModules';
import DetectedIssuesTable from './components/DetectedIssuesTable';
import RecommendationsList from './components/RecommendationsList';
import PriorityCharts from './components/PriorityCharts';
import AnalysisHistory from './components/AnalysisHistory';
import ReportModal from './components/ReportModal';
import NotWorkedOut from './components/NotWorkedOut';

import {
  AlertOctagon,
  Lightbulb,
  BarChart3,
  History
} from 'lucide-react';

import {
  patialaSectorDataset,
  initialMetrics,
  detectedIssues as defaultIssues,
  recommendations as defaultRecommendations,
  mapGapZones as defaultMapGapZones,
  mapInterventions as defaultMapInterventions,
  analysisHistoryLog
} from './data/sampleDatasets';
import { analyzeGeoJsonData, withPowerSwitch } from './utils/geoJsonAnalyzer';

export default function App() {
  // Signed-in user (null = signed out); authChecked flips once /api/me answers.
  const [user, setUser] = useState(null);
  const [authChecked, setAuthChecked] = useState(false);
  const [savedFilesVersion, setSavedFilesVersion] = useState(0);
  // Which GeoJSON is on the map: 'sample', a saved file's id, or 'custom-…' while
  // an uploaded file is not saved
  const [activeSourceId, setActiveSourceId] = useState('sample');
  // Why the last uploaded file could not be saved ('' = no problem)
  const [saveProblem, setSaveProblem] = useState('');

  useEffect(() => {
    api.me().then((d) => setUser(d.user)).catch(() => {}).finally(() => setAuthChecked(true));
  }, []);

  // Which top-level screen is showing: 'upload' (the standalone GeoJSON intake
  // page) or 'dashboard' (the full analysis workspace). The app opens on the
  // upload page and moves to the dashboard once data is provided.
  const [page, setPage] = useState('upload');
  const [activeNav, setActiveNav] = useState('dashboard');
  const [selectedAreaId, setSelectedAreaId] = useState('patiala-sector-4');

  // Active Detail Tab: 'issues' | 'recommendations' | 'visuals' | 'history'
  const [activeDetailTab, setActiveDetailTab] = useState('issues');

  // Active Dataset & GeoJSON state
  const [currentDataset, setCurrentDataset] = useState(patialaSectorDataset);
  const [currentFileMeta, setCurrentFileMeta] = useState({
    name: 'patiala_urban_sector_4.geojson',
    size: '148.5 KB',
    featureCount: patialaSectorDataset.geoJson.features.length,
    timestamp: 'May 2026'
  });

  // Result of analysing an uploaded file (null while the built-in sample is loaded)
  const [uploadAnalysis, setUploadAnalysis] = useState(null);
  const isSample = !uploadAnalysis;

  // Power Outage Telemetry Simulation
  const [powerSimulated, setPowerSimulated] = useState(false);

  // Issues & Recommendations state
  const [issues, setIssues] = useState(defaultIssues);
  const [recommendations, setRecommendations] = useState(defaultRecommendations);
  const [mapGapZones, setMapGapZones] = useState(defaultMapGapZones);
  const [mapInterventions, setMapInterventions] = useState(defaultMapInterventions);

  // Filters
  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [priorityFilter, setPriorityFilter] = useState('ALL');

  // Map Focus Coordinate trigger (for "View on Map" interactions)
  const [focusedLocation, setFocusedLocation] = useState(null);

  // Report Modal
  const [isReportModalOpen, setIsReportModalOpen] = useState(false);

  // Data Availability state
  const dataAvailability = useMemo(() => {
    const base = uploadAnalysis ? uploadAnalysis.dataAvailability : initialMetrics.dataAvailability;
    return withPowerSwitch(base, powerSimulated);
  }, [powerSimulated, uploadAnalysis]);

  // Compute live summary counts
  const summaryCounts = useMemo(() => {
    let high = 0;
    let medium = 0;
    let low = 0;

    issues.forEach((i) => {
      if (i.priority === 'HIGH') high++;
      else if (i.priority === 'MEDIUM') medium++;
      else low++;
    });

    // These keys must match the props SummaryMetrics reads. They did not:
    // the component was passed `summaryCounts.highPriority` and friends, which
    // were undefined, so React fell back to its hardcoded defaults of 6/11/7.
    // The dashboard then showed a total of 12 beside a breakdown summing to 24.
    return {
      totalIssues: issues.length,
      highPriority: high,
      mediumPriority: medium,
      lowPriority: low,
      recommendationsCount: recommendations.length
    };
  }, [issues, recommendations]);

  // Handle custom file upload
  const handleFileUpload = (geoJsonData, fileName, fileSize, alreadySaved = false) => {
    try {
      const analysis = analyzeGeoJsonData(geoJsonData);

      const customDataset = {
        id: 'custom-' + Date.now(),
        name: fileName.replace('.geojson', '').replace('.json', ''),
        auditDate: 'Real-time Ingest',
        areaKm2: 12.5,
        estimatedPopulation: 54000,
        hasPowerData: analysis.counts.power > 0,
        geoJson: geoJsonData
      };

      setCurrentDataset(customDataset);
      setUploadAnalysis(analysis);
      setActiveSourceId(customDataset.id);
      setSaveProblem('');
      // The built-in issues, recommendations, gap zones and proposed sites belong
      // to the sample dataset only; never show them for a user's own data.
      setIssues([]);
      setRecommendations([]);
      setFocusedLocation(null);
      setMapGapZones([]);
      setMapInterventions([]);
      setCurrentFileMeta({
        name: fileName,
        size: fileSize || 'Custom File',
        featureCount: geoJsonData.features.length,
        timestamp: 'Live Session'
      });

      setPowerSimulated(analysis.counts.power > 0);

      // Store the file in the user's account so it can be reviewed later.
      if (!alreadySaved) {
        api.saveFile({ name: fileName, sizeLabel: fileSize, geojson: geoJsonData })
          .then(({ id }) => {
            // Another dataset may have been opened while this one was being saved.
            setActiveSourceId((current) => (current === customDataset.id ? id : current));
            setSavedFilesVersion((v) => v + 1);
          })
          .catch((err) => setSaveProblem(
            `"${fileName}" was not saved, so it will be gone when you leave this page. ${
              err.status === 413 ? 'Files over 50 MB cannot be saved.' : err.message}`
          ));
      }

      // Input has been provided — move on to the main dashboard.
      goToDashboard();
    } catch (err) {
      alert('Error analyzing GeoJSON: ' + err.message);
    }
  };

  // Enter the main dashboard (from the upload page, or via sidebar nav).
  const goToDashboard = () => {
    setPage('dashboard');
    setActiveNav('dashboard');
    window.scrollTo(0, 0);
  };

  // Reset to default Patiala Sector Sample
  const handleResetToSample = () => {
    setActiveSourceId('sample');
    setSaveProblem('');
    setUploadAnalysis(null);
    setCurrentDataset(patialaSectorDataset);
    setCurrentFileMeta({
      name: 'patiala_urban_sector_4.geojson',
      size: '148.5 KB',
      featureCount: patialaSectorDataset.geoJson.features.length,
      timestamp: 'May 2026'
    });
    setPowerSimulated(false);
    setIssues(defaultIssues);
    setRecommendations(defaultRecommendations);
    setMapGapZones(defaultMapGapZones);
    setMapInterventions(defaultMapInterventions);
  };

  // Upload page's "Continue with the sample dataset" path — provides the
  // sample as input, then hands off to the dashboard just like a real upload.
  const handleUseSample = () => {
    handleResetToSample();
    goToDashboard();
  };

  // Switch Study Area
  const handleSelectArea = (areaId) => {
    setSelectedAreaId(areaId);
    // The study areas show the sample's data, so leave an uploaded file first.
    handleResetToSample();
    if (areaId === 'metro-east') {
      setCurrentFileMeta({
        name: 'metro_zone_east_density.geojson',
        size: '220.4 KB',
        featureCount: 312,
        timestamp: 'August 2026'
      });
      setPowerSimulated(false);
    } else if (areaId === 'greenfield-c') {
      setCurrentFileMeta({
        name: 'greenfield_district_zone_c.geojson',
        size: '185.0 KB',
        featureCount: 198,
        timestamp: 'June 2026'
      });
      setPowerSimulated(true);
    }
  };

  const handleLogout = async () => {
    await api.logout().catch(() => {});
    setUser(null);
    setPage('upload');
    setActiveNav('dashboard');
  };

  // Re-open a file stored in the database for review.
  const handleOpenSavedFile = (file) => {
    handleFileUpload(file.geojson, file.name, file.sizeLabel, true);
    setActiveSourceId(file.id);
  };

  // Handle "View on Map" requests
  const handleFocusOnMap = (coordinates, title, details, category, severity, priority) => {
    setFocusedLocation({
      coordinates,
      title,
      details,
      category,
      severity,
      priority
    });
    const mapEl = document.getElementById('interactive-map-section');
    if (mapEl) mapEl.scrollIntoView({ behavior: 'smooth' });
  };

  // Smooth Navigation Handler
  const handleNavigate = (navId) => {
    setActiveNav(navId);

    // Everything but these two pages is a part of the dashboard. Show it right
    // away, so that the part to scroll to is there.
    if (navId !== 'files' && navId !== 'upload') flushSync(() => setPage('dashboard'));

    if (navId === 'dashboard') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } else if (navId === 'files') {
      setPage('files');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } else if (navId === 'upload') {
      // The GeoJSON intake lives on its own page now — jump there.
      setPage('upload');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } else if (navId === 'map') {
      const el = document.getElementById('interactive-map-section');
      if (el) el.scrollIntoView({ behavior: 'smooth' });
    } else if (navId === 'issues') {
      setActiveDetailTab('issues');
      const el = document.getElementById('tabbed-details-section');
      if (el) el.scrollIntoView({ behavior: 'smooth' });
    } else if (navId === 'recommendations') {
      setActiveDetailTab('recommendations');
      const el = document.getElementById('tabbed-details-section');
      if (el) el.scrollIntoView({ behavior: 'smooth' });
    } else if (navId === 'visuals') {
      setActiveDetailTab('visuals');
      const el = document.getElementById('tabbed-details-section');
      if (el) el.scrollIntoView({ behavior: 'smooth' });
    } else if (navId === 'history') {
      setActiveDetailTab('history');
      const el = document.getElementById('tabbed-details-section');
      if (el) el.scrollIntoView({ behavior: 'smooth' });
    }
  };

  // Standalone GeoJSON intake page — shown first, and whenever the user
  // navigates back to "Upload GeoJSON" from the sidebar. It only takes
  // input; providing it (a file, or the sample dataset) hands off straight
  // to the dashboard, where everything about that data is then shown.
  if (!authChecked) return null;
  if (!user) return <AuthPage onAuthenticated={setUser} />;

  if (page === 'upload') {
    return (
      <>
        <div className="flex items-center justify-end gap-4 px-6 py-2 bg-white border-b border-neutral-200 text-xs text-neutral-500">
          <span>Signed in as <b className="text-neutral-800">{user.fullName}</b></span>
          <button onClick={() => handleNavigate('files')} className="font-semibold text-blue-600 hover:underline">Saved Files</button>
          <button onClick={handleLogout} className="font-semibold text-rose-600 hover:underline">Log out</button>
        </div>
        <UploadPage
          onFileUpload={handleFileUpload}
          onUseSample={handleUseSample}
        />
      </>
    );
  }

  return (
    <div className="min-h-screen bg-neutral-50 text-neutral-900 flex antialiased">
      {/* Left Sidebar */}
      <Sidebar
        issueCount={isSample ? issues.length : null}
        recommendationCount={isSample ? recommendations.length : null}
        activeNav={activeNav}
        onNavigate={handleNavigate}
        datasetName={currentDataset.name}
        user={user}
        onLogout={handleLogout}
      />

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Navbar */}
        <TopNavbar
          selectedArea={isSample ? selectedAreaId : null}
          onSelectArea={handleSelectArea}
          powerSimulated={powerSimulated}
          onTogglePowerSimulation={() => setPowerSimulated(!powerSimulated)}
          onExportReport={() => setIsReportModalOpen(true)}
        />

        {/* Content Container */}
        <main className="flex-1 p-6 max-w-7xl w-full mx-auto space-y-6">
          {page === 'files' ? (
            <SavedFilesPage refreshKey={savedFilesVersion} onOpenFile={handleOpenSavedFile} />
          ) : (<>
          <DatasetSelector
            activeSourceId={activeSourceId}
            openFileName={currentFileMeta.name}
            saveProblem={saveProblem}
            refreshKey={savedFilesVersion}
            onSelectSample={handleResetToSample}
            onSelectFile={handleOpenSavedFile}
          />
          {/* 1. Data Source: what was actually provided, and what it contains */}
          <DataSourceSummary
            currentFile={currentFileMeta}
            dataAvailability={dataAvailability}
            onChangeDataset={() => handleNavigate('upload')}
          />

          {/* 2. Main Interactive Map (Large, central visual element) */}
          <div id="interactive-map-section">
            <InteractiveMap
              dataset={currentDataset}
              mapGapZones={mapGapZones}
              mapInterventions={mapInterventions}
              powerAvailable={powerSimulated}
              focusedLocation={focusedLocation}
              onClearFocus={() => setFocusedLocation(null)}
            />
          </div>

          {/* 3. Analysis Summary Metrics Dashboard */}
          {isSample && <SummaryMetrics
            totalIssues={summaryCounts.totalIssues}
            highPriority={summaryCounts.highPriority}
            mediumPriority={summaryCounts.mediumPriority}
            lowPriority={summaryCounts.lowPriority}
            recommendationsCount={summaryCounts.recommendationsCount}
            activePriorityFilter={priorityFilter}
            onShowRecommendations={() => handleNavigate('recommendations')}
            onSelectPriorityFilter={(prio) => {
              setPriorityFilter(prio);
              setActiveDetailTab('issues');
              const el = document.getElementById('tabbed-details-section');
              if (el) el.scrollIntoView({ behavior: 'smooth' });
            }}
          />}

          {/* 4. Primary Infrastructure Analysis Modules (Water, Power, Healthcare, Education) */}
          {isSample && <AnalysisModules
            powerAvailable={powerSimulated}
            issues={issues}
            onFilterCategory={(cat) => {
              setCategoryFilter(cat);
              setActiveDetailTab('issues');
              const el = document.getElementById('tabbed-details-section');
              if (el) el.scrollIntoView({ behavior: 'smooth' });
            }}
            onFocusGap={handleFocusOnMap}
          />}

          {/* 5. Clean Tabbed Detail Section (Eliminates vertical clutter!) */}
          <div id="tabbed-details-section" className="space-y-4 pt-2">
            {/* Tab Navigation Pill Bar */}
            <div className="flex items-center justify-between border-b border-neutral-200 pb-3 flex-wrap gap-2">
              <div className="flex items-center gap-1.5 bg-white p-1 rounded-xl border border-neutral-200 shadow-sm">
                <button
                  onClick={() => setActiveDetailTab('issues')}
                  className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-2 transition-all ${
                    activeDetailTab === 'issues'
                      ? 'bg-blue-600 text-white shadow-sm'
                      : 'text-neutral-500 hover:text-neutral-900'
                  }`}
                >
                  <AlertOctagon className="w-3.5 h-3.5" />
                  <span>Detected Issues{isSample && ` (${issues.length})`}</span>
                </button>

                <button
                  onClick={() => setActiveDetailTab('recommendations')}
                  className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-2 transition-all ${
                    activeDetailTab === 'recommendations'
                      ? 'bg-blue-600 text-white shadow-sm'
                      : 'text-neutral-500 hover:text-neutral-900'
                  }`}
                >
                  <Lightbulb className="w-3.5 h-3.5" />
                  <span>Recommendations{isSample && ` (${recommendations.length})`}</span>
                </button>

                <button
                  onClick={() => setActiveDetailTab('visuals')}
                  className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-2 transition-all ${
                    activeDetailTab === 'visuals'
                      ? 'bg-blue-600 text-white shadow-sm'
                      : 'text-neutral-500 hover:text-neutral-900'
                  }`}
                >
                  <BarChart3 className="w-3.5 h-3.5" />
                  <span>Priority Visuals</span>
                </button>

                <button
                  onClick={() => setActiveDetailTab('history')}
                  className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-2 transition-all ${
                    activeDetailTab === 'history'
                      ? 'bg-blue-600 text-white shadow-sm'
                      : 'text-neutral-500 hover:text-neutral-900'
                  }`}
                >
                  <History className="w-3.5 h-3.5" />
                  <span>Analysis History</span>
                </button>
              </div>

              <span className="text-xs text-neutral-400 hidden sm:inline">
                Click any tab to view detailed records
              </span>
            </div>

            {/* Render ONLY Active Tab content for maximum cleanliness and zero clutter */}
            {!isSample && activeDetailTab !== 'history' && <NotWorkedOut />}

            {isSample && activeDetailTab === 'issues' && (
              <DetectedIssuesTable
                issues={issues}
                categoryFilter={categoryFilter}
                priorityFilter={priorityFilter}
                onCategoryFilterChange={(cat) => setCategoryFilter(cat)}
                onPriorityFilterChange={(prio) => setPriorityFilter(prio)}
                onFocusOnMap={handleFocusOnMap}
              />
            )}

            {isSample && activeDetailTab === 'recommendations' && (
              <RecommendationsList
                recommendations={recommendations}
                onFocusOnMap={handleFocusOnMap}
              />
            )}

            {isSample && activeDetailTab === 'visuals' && (
              <PriorityCharts
                issues={issues}
                powerAvailable={powerSimulated}
              />
            )}

            {activeDetailTab === 'history' && (
              <AnalysisHistory
                historyItems={analysisHistoryLog}
                onLoadSnapshot={(snapId) => {
                  if (snapId === 'hist-1') handleSelectArea('patiala-sector-4');
                  else if (snapId === 'hist-2') handleSelectArea('metro-east');
                  else if (snapId === 'hist-3') handleSelectArea('greenfield-c');
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
                onExportReport={() => setIsReportModalOpen(true)}
              />
            )}
          </div>
          </>)}
        </main>

        {/* Global Footer */}
        <footer className="border-t border-neutral-200 bg-white py-4 px-6 text-center text-xs text-neutral-400">
          <div className="flex flex-col sm:flex-row items-center justify-between gap-2 max-w-7xl mx-auto">
            <p>
              Smart City Infrastructure Analysis and Recommendation System &bull; Municipal GIS Platform
            </p>
            <p className="text-neutral-500">
              Zero-Assumption Engine &bull; ISO 37120 Compliant
            </p>
          </div>
        </footer>
      </div>

      {/* Official Audit Report Modal */}
      <ReportModal
        isOpen={isReportModalOpen}
        onClose={() => setIsReportModalOpen(false)}
        datasetName={currentDataset.name}
        isSample={isSample}
        dataAvailability={dataAvailability}
        issues={issues}
        recommendations={recommendations}
        powerAvailable={powerSimulated}
      />
    </div>
  );
}

import React from 'react';
import { NOT_WORKED_OUT } from '../utils/geoJsonAnalyzer';

// Takes the place of results that exist for the sample dataset only.
export default function NotWorkedOut() {
  return (
    <p className="bg-white border border-neutral-200 rounded-xl p-4 shadow-sm text-xs text-neutral-600">
      {NOT_WORKED_OUT}
    </p>
  );
}

export interface TreatmentRecord {
  _id: string;
  source_citation: string;
  treatment: string;
  illness: string;
  comparator: string;
  comparator_key: string;
  unit: string;
  hedges_g: number;
  ci_lower: number | null;
  ci_upper: number | null;
  sample_size_n: number;
  num_trials: number | null;
  clinician_hours: number;
  patient_hours: number;
  friction_score: number;
  hours_notes: string | null;
  notes: string | null;
}

export interface ModalitySummary {
  treatment: string;
  studyCount: number;
  totalN: number;
  totalTrials: number;
  weightedG: number;
  minG: number;
  maxG: number;
  weightedFriction: number;
  weightedClinicianHours: number;
  weightedPatientHours: number;
  studies: TreatmentRecord[];
}

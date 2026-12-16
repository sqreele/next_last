import { DateRange } from "react-day-picker";
import { JOB_STATUS_CHART_COLORS } from "@/app/design-system/status-colors";
// NextAuth module augmentation removed; using Auth0 compat session shape

export interface User {
  id: string;
  username: string;
  email: string | null;
  first_name?: string;
  last_name?: string;
  full_name?: string;
  display_name?: string;
  name?: string;
  profile_image: string | null;
  positions: string;
  properties: Property[];
  users?: number[];
  created_at: string;
}

export interface ProfileImage {
  profile_image: string | null;
  properties: Property[];
}

export interface UserProfile {
  id: string;
  user?: string;
  username: string;
  email: string | null;
  first_name?: string | null;
  last_name?: string | null;
  full_name?: string | null;
  display_name?: string | null;
  profile_image: string | null;
  positions: string;
  /** Read-only accessible-property compatibility projection from the API. */
  properties: Property[];
  created_at: string;

}

export interface UserContextType {
  userProfile: UserProfile | null;
  selectedProperty: string | null;
  setSelectedProperty: (propertyId: string | null) => void;
  loading: boolean;
  error: string | null;
  refetch: () => Promise<UserProfile | null>;
}

export type JobStatus = 'pending' | 'in_progress' | 'completed' | 'cancelled' | 'waiting_sparepart';
export type JobPriority = 'low' | 'medium' | 'high' | 'critical';

export interface JobImage {
  id: number;
  image_url: string;
  jpeg_url?: string;
  uploaded_by?: number | string | User | null;
  uploaded_at: string;
}

export interface Topic {
  id: number;
  title: string;
  description: string | null;
}

export interface TopicFromAPI {
  id: number;
  title: string;
  description: string | null;
}

export interface CreateJobTopicOptions {
  topics: TopicFromAPI[];
  allow_custom: boolean;
}

export interface Room {
  room_id: number;
  name: string;
  room_type: string;
  is_active: boolean;
  created_at: string;
  properties?: (number | string | Property)[];
  property_id?: string | null;
  property_pk?: number | null;
}

export interface Job {
  id: number;
  job_id: string;
  title?: string;
  description: string;
  status: JobStatus;
  priority: JobPriority;
  created_at: string;
  updated_at: string;
  completed_at: string | null;
  user: number | string | User;
  user_name?: string;
  technician_name?: string;
  created_by_name?: string;
  updated_by_name?: string;
  updated_by?: number | string | User | null;
  profile_image?: ProfileImage | null;
  images?: JobImage[];
  topics?: Topic[];
  rooms?: Room[];
  room_name?: string;
  property_id?: string | number;
  properties?: Array<string | number | { property_id?: string | number; id?: string | number }>; // Added
  remarks?: string | undefined | null;
  is_defective?: boolean;
  image_urls?: string[];
  is_preventivemaintenance?: boolean;
  urgency?: string;
  category?: string;
  area?: AreaSummary | null;
  area_id?: number | null;
  area_name?: string | null;
  machine?: {
    machine_id: string;
    name: string;
    brand?: string | null;
    serial_number?: string | null;
    location?: string | null;
    description?: string | null;
    asset_tag?: string | null;
  } | null;
  documents?: Array<{ id: number; name: string; size: number; url: string }>;
  comments_count?: number;
  can_operate?: boolean;
  can_assign?: boolean;
}

export interface Property {
  can_edit?: boolean;
  tenant?: number | null;
  room_count?: number;
  user_count?: number;
  id: string | number;
  property_id: string;
  name: string;
  timezone?: string;
  description?: string | null | undefined;
  created_at?: string;
  rooms?: Room[];
}

export interface Area {
  id: number;
  name: string;
  description?: string | null;
  is_active: boolean;
  property: number;
  property_name?: string;
  property_uuid?: string;
  jobs_count?: number;
  created_at?: string;
  updated_at?: string;
}

export interface AreaSummary {
  id: number;
  name: string;
  is_active: boolean;
  property_id?: string;
  property_name?: string;
}

export interface JobComment {
  id: number;
  job: number;
  comment: string;
  author_id?: number | null;
  author_username?: string | null;
  author_name?: string | null;
  created_at: string;
  updated_at: string;
}

export interface JobCardProps {
  job: Job;
}

export interface JobListProps {
  jobs: Job[];
}

export interface PaginationProps {
  totalPages: number;
  currentPage: number;
  onPageChange: (page: number) => void;
}

export interface UserFilterProps {
  users: (string | { id: string; username: string })[];
  selectedUser: string | null;
  onSelectUser: (user: string | null) => void;
}

export type TabValue = 'all' | 'waiting_sparepart' | 'pending' | 'in_progress' | 'completed' | 'cancelled' | 'defect' | 'preventive_maintenance';
export type SortOrder = 'Newest first' | 'Oldest first';

export interface FilterState {
  search: string;
  status: JobStatus | "all";
  priority: JobPriority | "all";
  dateRange?: DateRange;
  is_preventivemaintenance?: boolean | null;
  is_defective?: boolean | null;
  user?: string | null;
  topic?: string | number | null;
  room?: string | number | null;
  property?: string | number | null;
}

export interface SortState {
  field: 'created_at' | 'updated_at' | 'completed_at' | 'priority' | 'status';
  direction: 'asc' | 'desc';
}

export interface ApiResponse<T = any> {
  success?: boolean;
  data?: T;
  message?: string;
  error?: string;
}

export interface PaginatedResponse<T> {
  count: number;
  next: string | null;
  previous: string | null;
  results: T[];
}

export interface JobsPDFProps {
  jobs: Job[];
  filter: TabValue;
}

export const STATUS_COLORS: Record<JobStatus, string> = JOB_STATUS_CHART_COLORS;

export const FILTER_TITLES: Record<TabValue, string> = {
  all: 'All Jobs Report',
  waiting_sparepart: 'Waiting Parts Report',
  pending: 'Pending Jobs Report',
  in_progress: 'In Progress Report',
  completed: 'Completed Jobs Report',
  cancelled: 'Cancelled Jobs Report',
  defect: 'Defective Jobs Report',
  preventive_maintenance: 'Preventive Maintenance Report',
};

export const PRIORITY_COLORS: Record<JobPriority, string> = {
  low: '#16A34A',
  medium: '#2563EB',
  high: '#F97316',
  critical: '#DC2626',
};

export const PRIORITY_VARIANTS = {
  critical: 'destructive',
  high: 'destructive',
  medium: 'secondary',
  low: 'outline',
  default: 'default',
} as const;

export const STATUS_VARIANTS = {
  completed: 'outline',
  in_progress: 'secondary',
  pending: 'default',
  cancelled: 'destructive',
  waiting_sparepart: 'default',
  default: 'default',
} as const;

export interface RegisterFormData {
  username: string;
  email: string;
  password: string;
}

export interface ErrorState {
  message: string;
  field?: string;
}

export const ITEMS_PER_PAGE = 25;
export const MAX_VISIBLE_PAGES = 5;

export interface SearchCriteria {
  query?: string;
  category?: 'Jobs' | 'Properties' | 'All';
  status?: string;
  dateRange?: {
    start?: string;
    end?: string;
  };
  page?: number;
  pageSize?: number;
}

export interface SearchResponse {
  jobs: Job[];
  properties: Property[];
  totalCount: number;
  error?: string;
}

export interface DRFValidationError {
  [key: string]: string[];
}

export interface DRFErrorResponse {
  detail?: string;
  [key: string]: string | string[] | undefined;
}

export type PageProps<TParams = { jobId: string }, TSearchParams = { [key: string]: string | string[] | undefined }> = {
  params: TParams;
  searchParams: TSearchParams;
};
export interface PaginationProps {
  totalPages: number;
  currentPage: number;
  onPageChange: (page: number) => void;
}
export interface ServiceResponse<T> {
  success: boolean;
  data?: T;
  message?: string;
  error?: string;
}

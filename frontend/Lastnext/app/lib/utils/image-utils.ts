/** Encode raw characters while preserving escapes already supplied by storage. */
function encodeImageUrl(url: string): string {
  return encodeURI(url).replace(/%25([0-9a-f]{2})/gi, '%$1');
}

/**
 * Get the base media URL for the current environment
 */
export function getMediaBaseUrl(): string {
  // Always use relative URLs for consistency between server and client
  // This prevents hydration mismatches and works with Next.js image optimization
  return '';
}

/**
 * Converts internal Docker URLs to external URLs for browser access
 * This is needed because the browser can't resolve internal Docker hostnames
 */
export function fixImageUrl(imageUrl: string | null | undefined): string | null {
  // Handle null, undefined, or non-string values
  if (!imageUrl || typeof imageUrl !== 'string') {
    return null;
  }
  
  const normalizedInput = imageUrl.trim().replace(/\\/g, '/');

  // Preserve the signed path and query byte-for-byte for private object URLs.
  if (normalizedInput.startsWith('https://staymaint-media.sgp1.digitaloceanspaces.com/')) {
    return normalizedInput;
  }

  const mediaIndex = normalizedInput.indexOf('/media/');

  // Django can build absolute media URLs using the host that received the API
  // request (for example the Docker-only `backend:8000` host). Always serve
  // application media through the browser's current origin instead. Besides
  // making those internal hosts reachable, this also keeps machine photos
  // working when the frontend is exposed through a domain other than the API's
  // configured canonical domain.
  if (mediaIndex >= 0) {
    const mediaPath = normalizedInput.slice(mediaIndex).replace(/^\/media\/(?:media\/)+/i, '/media/');
    return encodeImageUrl(mediaPath);
  }

  // If it's already a relative URL starting with /media/, return as is
  if (normalizedInput.startsWith('/media/')) {
    return encodeImageUrl(normalizedInput.replace(/^\/media\/(?:media\/)+/i, '/media/'));
  }
  
  // If it's a full external URL, handle it properly
  if (normalizedInput.startsWith('http')) {
    // Handle Docker internal URLs that need to be converted to external URLs
    if (normalizedInput.includes('backend:8000') || normalizedInput.includes('django-backend:8000')) {
      // In production, convert to the production domain
      if (process.env.NODE_ENV === 'production') {
        const productionUrl = normalizedInput
          .replace('http://backend:8000', 'https://staymaint.com')
          .replace('http://django-backend:8000', 'https://staymaint.com');
        return productionUrl;
      } else {
        // In development, convert to localhost URLs for browser access
        const externalUrl = normalizedInput
          .replace('http://backend:8000', 'http://localhost:8000')
          .replace('http://django-backend:8000', 'http://localhost:8000');
        return externalUrl;
      }
    }
    
    // Handle localhost:8000 URLs - preserve external URLs for media files
    if (normalizedInput.includes('localhost:8000')) {
      // For media files, keep the external URL to avoid Next.js image optimization issues
      if (normalizedInput.includes('/media/')) {
        return encodeImageUrl(normalizedInput);
      }
      // For non-media files, use relative path
      const relativePath = normalizedInput.replace('http://localhost:8000', '');
      return relativePath;
    }
    
    // For other external URLs, return them as-is for Next.js Image component
    // The unoptimized prop will be used to bypass Next.js optimization
    return encodeImageUrl(normalizedInput);
  }
  
  // If it's a relative path without /media/, prepend /media/
  if (normalizedInput.startsWith('maintenance_job_images/') || normalizedInput.startsWith('profile_images/')) {
    return encodeImageUrl(`/media/${normalizedInput}`);
  }
  
  // Default case: prepend /media/
  return encodeImageUrl(`/media/${normalizedInput.replace(/^\/+/, '')}`);
}

/**
 * Fixes image URLs in a job object
 */
export function fixJobImageUrls(job: any): any {
  if (!job || typeof job !== 'object') return job;
  
  const fixedJob = { ...job };
  
  // Fix image_urls array
  if (Array.isArray(fixedJob.image_urls)) {
    fixedJob.image_urls = fixedJob.image_urls.map((url: string) => fixImageUrl(url)).filter(Boolean);
  }
  
  // Fix images array
  if (Array.isArray(fixedJob.images)) {
    fixedJob.images = fixedJob.images.map((img: any) => {
      if (img && typeof img === 'object') {
        return {
          ...img,
          image_url: fixImageUrl(img.image_url),
          jpeg_url: fixImageUrl(img.jpeg_url)
        };
      }
      return img;
    });
  }
  
  // Fix profile_image
  if (fixedJob.profile_image && typeof fixedJob.profile_image === 'object') {
    fixedJob.profile_image = {
      ...fixedJob.profile_image,
      profile_image: fixImageUrl(fixedJob.profile_image.profile_image)
    };
  }
  
  // Fix user profile_image
  if (fixedJob.user && typeof fixedJob.user === 'object') {
    fixedJob.user = {
      ...fixedJob.user,
      profile_image: fixImageUrl(fixedJob.user.profile_image)
    };
  }
  
  return fixedJob;
}

/**
 * Creates a consistent image URL for any image source
 */
export function createImageUrl(imageSource: string | null | undefined, fallbackPath?: string): string | null {
  if (!imageSource) {
    return fallbackPath ? fallbackPath : null;
  }
  
  return fixImageUrl(imageSource);
}

/**
 * Validates if an image URL is accessible
 */
export async function validateImageUrl(url: string): Promise<boolean> {
  try {
    const response = await fetch(url, { method: 'HEAD' });
    return response.ok;
  } catch {
    return false;
  }
}

/**
 * Fixes image URLs in an array of jobs
 */
export function fixJobsImageUrls(jobs: any[]): any[] {
  if (!Array.isArray(jobs)) return [];
  
  return jobs
    .filter(job => job && typeof job === 'object')
    .map(job => fixJobImageUrls(job))
    .filter(job => job !== null);
}

/**
 * Sanitizes job data to ensure all string fields are actually strings
 * This prevents issues with non-string values being passed to string methods
 */
export function sanitizeJobData(job: any): any {
  if (!job || typeof job !== 'object') return job;
  
  const sanitized = { ...job };
  
  // Ensure all string fields are actually strings (excluding user and updated_by which can be objects)
  const stringFields = [
    'description', 'status', 'priority', 'remarks', 'job_id',
    'created_at', 'updated_at', 'completed_at'
  ];
  
  stringFields.forEach(field => {
    if (sanitized[field] !== null && sanitized[field] !== undefined) {
      sanitized[field] = String(sanitized[field]);
    }
  });
  
  // Handle user field - preserve object structure if it's an object, convert to string if it's a primitive
  if (sanitized.user !== null && sanitized.user !== undefined) {
    if (typeof sanitized.user === 'object') {
      // Keep the user object as is
      sanitized.user = sanitized.user;
    } else {
      // Convert primitive values to string
      sanitized.user = String(sanitized.user);
    }
  }
  
  // Handle updated_by field - preserve object structure if it's an object, convert to string if it's a primitive
  if (sanitized.updated_by !== null && sanitized.updated_by !== undefined) {
    if (typeof sanitized.updated_by === 'object') {
      // Keep the updated_by object as is
      sanitized.updated_by = sanitized.updated_by;
    } else {
      // Convert primitive values to string
      sanitized.updated_by = String(sanitized.updated_by);
    }
  }
  
  return sanitized;
}

/**
 * Sanitizes an array of jobs
 */
export function sanitizeJobsData(jobs: any[]): any[] {
  if (!Array.isArray(jobs)) return [];
  
  return jobs
    .filter(job => job && typeof job === 'object')
    .map(job => sanitizeJobData(job))
    .filter(job => job !== null);
}

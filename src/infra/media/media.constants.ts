export const PROPERTY_IMAGE_MAX_BYTES = 5 * 1024 * 1024;
export const PROPERTY_IMAGE_MAX_COUNT = 10;
export const CLOUDINARY_PROPERTY_FOLDER = 'lodgify/properties';

export const PROPERTY_IMAGE_MIME_EXTENSIONS: Readonly<Record<string, string>> = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
};

export const PROPERTY_IMAGE_ALLOWED_MIME_TYPES = new Set(
  Object.keys(PROPERTY_IMAGE_MIME_EXTENSIONS),
);

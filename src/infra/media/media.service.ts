import {BadRequestException,Injectable,InternalServerErrorException,} from '@nestjs/common';
import { v2 as cloudinary } from 'cloudinary';
import * as crypto from 'crypto';
import {CLOUDINARY_PROPERTY_DOCUMENT_FOLDER,CLOUDINARY_PROPERTY_FOLDER, PROPERTY_DOCUMENT_ALLOWED_MIME_TYPES, PROPERTY_DOCUMENT_MIME_EXTENSIONS,PROPERTY_IMAGE_ALLOWED_MIME_TYPES,PROPERTY_IMAGE_MAX_BYTES,PROPERTY_IMAGE_MAX_COUNT,PROPERTY_DOCUMENT_MAX_BYTES,} from './media.constants';

export interface UploadedPropertyImage {
  readonly buffer: Buffer;
  readonly mimetype: string;
  readonly size: number;
}

export interface UploadedPropertyDocument {
  readonly buffer: Buffer;
  readonly mimetype: string;
  readonly size: number;
  readonly originalname: string;
}

export interface UploadedPropertyDocumentResult {
  readonly url: string;
  readonly fileName: string;
  readonly mimeType: string;
  readonly size: number;
}

function hasImageSignature(file: UploadedPropertyImage): boolean {
  const { buffer, mimetype } = file;
  if (buffer.length < 12) {
    return false;
  }

  if (mimetype === 'image/png') {
    return (
      buffer[0] === 0x89 &&
      buffer[1] === 0x50 &&
      buffer[2] === 0x4e &&
      buffer[3] === 0x47 &&
      buffer[4] === 0x0d &&
      buffer[5] === 0x0a &&
      buffer[6] === 0x1a &&
      buffer[7] === 0x0a
    );
  }

  if (mimetype === 'image/jpeg') {
    return buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  }

  return (
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  );
}

function hasDocumentSignature(file: UploadedPropertyDocument): boolean {
  if (file.mimetype === 'application/pdf') {
    return (
      file.buffer.length >= 5 &&
      file.buffer.subarray(0, 5).toString('ascii') === '%PDF-'
    );
  }

  return hasImageSignature(file);
}

function documentFileName(file: UploadedPropertyDocument, extension: string): string {
  const baseName = (file.originalname ?? '')
    .split(/[\\/]/)
    .pop()
    ?.trim()
    .replace(/[^\w.\- ]+/g, '')
    .slice(0, 120);

  return baseName && baseName !== '.' ? baseName : `document${extension}`;
}

@Injectable()
export class MediaService {
  async uploadPropertyImages(
    files: readonly UploadedPropertyImage[],
  ): Promise<string[]> {
    if (files.length === 0) {
      throw new BadRequestException('Choose at least one property image.');
    }

    if (files.length > PROPERTY_IMAGE_MAX_COUNT) {
      throw new BadRequestException(
        `You can upload at most ${PROPERTY_IMAGE_MAX_COUNT} property images at once.`,
      );
    }

    for (const file of files) {
      if (!PROPERTY_IMAGE_ALLOWED_MIME_TYPES.has(file.mimetype)) {
        throw new BadRequestException(
          'Property images must be PNG, JPEG, or WebP files.',
        );
      }
      if (file.buffer.length === 0 || file.size > PROPERTY_IMAGE_MAX_BYTES) {
        throw new BadRequestException(
          'Each property image must be non-empty and no larger than 5 MB.',
        );
      }
      if (!hasImageSignature(file)) {
        throw new BadRequestException('An uploaded file is not a valid image.');
      }
    }

    this.configureCloudinary();

    return Promise.all(files.map((file) => this.uploadPropertyImage(file)));
  }

  async uploadPropertyDocument(
    file: UploadedPropertyDocument,
  ): Promise<UploadedPropertyDocumentResult> {
    if (!file || !file.buffer) {
      throw new BadRequestException('Choose a property document to upload.');
    }

    if (!PROPERTY_DOCUMENT_ALLOWED_MIME_TYPES.has(file.mimetype)) {
      throw new BadRequestException('Property documents must be PDF, JPEG, or PNG files.');
    }

    if (file.buffer.length === 0 || file.size > PROPERTY_DOCUMENT_MAX_BYTES) {
      throw new BadRequestException(
        'Each property document must be non-empty and no larger than 5 MB.',
      );
    }

    if (!hasDocumentSignature(file)) {
      throw new BadRequestException('An uploaded file is not a valid PDF, JPEG, or PNG document.');
    }

    this.configureCloudinary();

    const extension = PROPERTY_DOCUMENT_MIME_EXTENSIONS[file.mimetype];

    return new Promise((resolve, reject) => {
      const stream = cloudinary.uploader.upload_stream(
        {
          folder: CLOUDINARY_PROPERTY_DOCUMENT_FOLDER,
          public_id: `${crypto.randomUUID()}${extension}`,
          resource_type: 'raw',
          overwrite: false,
        },
        (error, result) => {
          if (error || !result) {
            reject(
              error ??
                new InternalServerErrorException(
                  'Cloudinary did not return an uploaded property document.',
                ),
            );
            return;
          }

          resolve({
            url: result.secure_url,
            fileName: documentFileName(file, extension),
            mimeType: file.mimetype,
            size: file.size,
          });
        },
      );

      stream.end(file.buffer);
    });
  }

  private configureCloudinary(): void {
    const cloudName = process.env.CLOUDINARY_CLOUD_NAME;
    const apiKey = process.env.CLOUDINARY_API_KEY;
    const apiSecret = process.env.CLOUDINARY_API_SECRET;

    if (!cloudName || !apiKey || !apiSecret) {
      throw new InternalServerErrorException(
        'Cloudinary is not configured. Set CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, and CLOUDINARY_API_SECRET.',
      );
    }

    cloudinary.config({
      cloud_name: cloudName,
      api_key: apiKey,
      api_secret: apiSecret,
      secure: true,
    });
  }

  private uploadPropertyImage(file: UploadedPropertyImage): Promise<string> {
    return new Promise((resolve, reject) => {
      const stream = cloudinary.uploader.upload_stream(
        {
          folder: CLOUDINARY_PROPERTY_FOLDER,
          public_id: crypto.randomUUID(),
          resource_type: 'image',
          overwrite: false,
          transformation: [
            {
              width: 1600,
              height: 1600,
              crop: 'limit',
              quality: 'auto',
              fetch_format: 'auto',
            },
          ],
        },
        (error, result) => {
          if (error || !result) {
            reject(
              error ??
                new InternalServerErrorException(
                  'Cloudinary did not return an uploaded property image.',
                ),
            );
            return;
          }

          resolve(result.secure_url);
        },
      );

      stream.end(file.buffer);
    });
  }
}

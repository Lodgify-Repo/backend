import { BadRequestException } from '@nestjs/common';
import { v2 as cloudinary } from 'cloudinary';
import { MediaService, type UploadedPropertyDocument, type UploadedPropertyImage } from './media.service';

jest.mock('cloudinary', () => ({
  v2: {
    config: jest.fn(),
    uploader: {
      upload_stream: jest.fn(),
    },
  },
}));

const cloudinaryMock = cloudinary as unknown as {
  config: jest.Mock;
  uploader: { upload_stream: jest.Mock };
};

const png: UploadedPropertyImage = {
  buffer: Buffer.from([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0,
  ]),
  mimetype: 'image/png',
  size: 12,
};

describe('MediaService', () => {
  let service: MediaService;
  let originalCloudName: string | undefined;
  let originalApiKey: string | undefined;
  let originalApiSecret: string | undefined;

  beforeEach(() => {
    originalCloudName = process.env.CLOUDINARY_CLOUD_NAME;
    originalApiKey = process.env.CLOUDINARY_API_KEY;
    originalApiSecret = process.env.CLOUDINARY_API_SECRET;
    process.env.CLOUDINARY_CLOUD_NAME = 'test-cloud';
    process.env.CLOUDINARY_API_KEY = 'test-key';
    process.env.CLOUDINARY_API_SECRET = 'test-secret';
    service = new MediaService();
  });

  afterEach(() => {
    jest.clearAllMocks();
    if (originalCloudName === undefined) {
      delete process.env.CLOUDINARY_CLOUD_NAME;
    } else {
      process.env.CLOUDINARY_CLOUD_NAME = originalCloudName;
    }
    if (originalApiKey === undefined) {
      delete process.env.CLOUDINARY_API_KEY;
    } else {
      process.env.CLOUDINARY_API_KEY = originalApiKey;
    }
    if (originalApiSecret === undefined) {
      delete process.env.CLOUDINARY_API_SECRET;
    } else {
      process.env.CLOUDINARY_API_SECRET = originalApiSecret;
    }
  });

  it('uploads property images to Cloudinary and returns their URLs', async () => {
    cloudinaryMock.uploader.upload_stream.mockImplementation(
      (
        _options: unknown,
        callback: (error: Error | null, result: { secure_url: string }) => void,
      ) => ({
        end: () => callback(null, { secure_url: 'https://example.com/property.png' }),
      }),
    );

    const result = await service.uploadPropertyImages([png]);

    expect(result).toEqual(['https://example.com/property.png']);
    expect(cloudinaryMock.config).toHaveBeenCalledWith(
      expect.objectContaining({ cloud_name: 'test-cloud' }),
    );
  });

  it('rejects unsupported image types', async () => {
    await expect(
      service.uploadPropertyImages([
        { ...png, mimetype: 'application/pdf' },
      ]),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(cloudinaryMock.uploader.upload_stream).not.toHaveBeenCalled();
  });

  it('rejects files that are not valid images', async () => {
    await expect(
      service.uploadPropertyImages([
        { buffer: Buffer.from('not-an-image'), mimetype: 'image/png', size: 12 },
      ]),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(cloudinaryMock.uploader.upload_stream).not.toHaveBeenCalled();
  });

  describe('property documents', () => {
    const pdf: UploadedPropertyDocument = {
      buffer: Buffer.from('%PDF-1.7\n%EOF\n'),
      mimetype: 'application/pdf',
      size: 14,
      originalname: 'certificate-of-occupancy.pdf',
    };

    it('uploads a PDF document and reports its file name', async () => {
      cloudinaryMock.uploader.upload_stream.mockImplementation(
        (
          _options: unknown,
          callback: (error: Error | null, result: { secure_url: string }) => void,
        ) => ({
          end: () => callback(null, { secure_url: 'https://example.com/doc.pdf' }),
        }),
      );

      const result = await service.uploadPropertyDocument(pdf);

      expect(result).toEqual({
        url: 'https://example.com/doc.pdf',
        fileName: 'certificate-of-occupancy.pdf',
        mimeType: 'application/pdf',
        size: 14,
      });
    });

    it('rejects document types outside PDF, JPEG, and PNG', async () => {
      await expect(
        service.uploadPropertyDocument({ ...pdf, mimetype: 'image/webp' }),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(cloudinaryMock.uploader.upload_stream).not.toHaveBeenCalled();
    });

    it('rejects a PDF that does not start with the PDF signature', async () => {
      await expect(
        service.uploadPropertyDocument({
          ...pdf,
          buffer: Buffer.from('not-really-a-pdf'),
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(cloudinaryMock.uploader.upload_stream).not.toHaveBeenCalled();
    });
  });
});

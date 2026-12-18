import type { IncomingMessage } from 'node:http';
import type { Attachment } from '@friday/contracts';
import {
  BadRequestException,
  Controller,
  Get,
  Headers,
  NotFoundException,
  Param,
  PayloadTooLargeException,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard } from '../tenancy/auth.guard.js';
import { FilesService, MAX_FILE_BYTES } from './files.service.js';

/** The bit of Express's response this needs. */
interface SendFile {
  sendFile(path: string, options: { headers: Record<string, string>; dotfiles: 'allow' }): void;
}

/** Uploads for chat, and the signed links that serve them. */
@Controller('files')
export class FilesController {
  constructor(private readonly files: FilesService) {}

  /**
   * The raw file as the body (Content-Type: application/octet-stream), its name in X-File-Name
   * (URI-encoded) and its type in X-File-Type.
   */
  @Post()
  @UseGuards(AuthGuard)
  async upload(
    @Req() req: IncomingMessage,
    @Headers('x-file-name') rawName: string | undefined,
    @Headers('x-file-type') type: string | undefined,
  ): Promise<Attachment> {
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of req as AsyncIterable<Buffer>) {
      size += chunk.length;
      if (size > MAX_FILE_BYTES) throw new PayloadTooLargeException('That file is over 25 MB');
      chunks.push(chunk);
    }
    if (size === 0) throw new BadRequestException('The file is empty');
    let name = 'file';
    try {
      name = decodeURIComponent(rawName ?? 'file');
    } catch {}
    return this.files.save({
      name,
      ...(type ? { mime: type.slice(0, 120) } : {}),
      bytes: Buffer.concat(chunks),
    });
  }

  /** Public, but only with the link's signature. */
  @Get([':id', ':id/:name'])
  async serve(
    @Param('id') id: string,
    @Query('k') k: string | undefined,
    @Query('download') download: string | undefined,
    @Res() res: SendFile,
  ): Promise<void> {
    const file = k ? await this.files.open(id, k) : null;
    if (!file) throw new NotFoundException('No such file');
    const inline =
      /^(image\/(png|jpeg|gif|webp|avif|bmp)|video\/|audio\/|application\/pdf$|text\/plain$)/.test(
        file.meta.mime,
      );
    // The store lives under ~/.friday: Express skips dot-folders unless told otherwise.
    res.sendFile(file.path, {
      dotfiles: 'allow',
      headers: {
        'Content-Type': file.meta.mime,
        'Content-Disposition': `${inline && download === undefined ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(file.meta.name)}`,
        'Cache-Control': 'private, max-age=31536000, immutable',
        'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy':
          "default-src 'none'; img-src 'self'; media-src 'self'; style-src 'unsafe-inline'; sandbox",
        'Cross-Origin-Resource-Policy': 'cross-origin',
      },
    });
  }
}

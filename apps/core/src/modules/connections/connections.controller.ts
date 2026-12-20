import { type ConnectionDto, ConnectionInput } from '@friday/contracts';
import { Body, Controller, Delete, Get, HttpCode, Param, Post, UseGuards } from '@nestjs/common';
import { UuidPipe, ZodPipe } from '../../platform/http.js';
import { AuthGuard, Roles } from '../tenancy/auth.guard.js';
import { ConnectionsService } from './connections.service.js';

/** Systems Friday uses through their API. Keys come in here and never go back out. */
@Controller('connections')
@UseGuards(AuthGuard)
@Roles('owner')
export class ConnectionsController {
  constructor(private readonly connections: ConnectionsService) {}

  @Get()
  list(): Promise<ConnectionDto[]> {
    return this.connections.list();
  }

  @Post()
  add(@Body(new ZodPipe(ConnectionInput)) body: ConnectionInput): Promise<ConnectionDto> {
    return this.connections.add(body);
  }

  @Delete(':id')
  @HttpCode(204)
  async remove(@Param('id', UuidPipe) id: string): Promise<void> {
    await this.connections.remove(id);
  }
}

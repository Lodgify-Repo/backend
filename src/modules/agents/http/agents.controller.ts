import { Body, Controller, Get, Param, Post, Request, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '@/common/guards/jwt-auth.guard';
import { AgentsService } from '../services/agents.service';
import { CreateAgentReviewDto } from '../dto/agents.dto';

interface AuthenticatedRequest {
  readonly user: { readonly id: string };
}

@ApiTags('Agents')
@ApiBearerAuth('access-token')
@Controller('agents')
export class AgentsController {
  constructor(private readonly agentsService: AgentsService) {}

  @Get()
  @ApiOperation({ summary: 'Public directory of agents with verified badges and reviews' })
  async getDirectory() {
    return this.agentsService.getDirectory();
  }

  @Get(':id/reviews')
  @ApiOperation({ summary: 'Public client reviews for an agent' })
  async getReviews(@Param('id') id: string) {
    return this.agentsService.getReviews(id);
  }

  @Post(':id/reviews')
  @UseGuards(JwtAuthGuard)
  @ApiOperation({ summary: 'Leave a review after a completed booking' })
  async createReview(
    @Request() request: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() dto: CreateAgentReviewDto,
  ) {
    return this.agentsService.createReview(request.user.id, id, dto);
  }
}

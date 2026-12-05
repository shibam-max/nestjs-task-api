import { Body, Controller, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../auth/current-user.decorator';
import { AuthUser } from '../auth/jwt.strategy';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { AssistantBreakdownDto, AssistantChatDto } from './assistant.dto';
import { AssistantService } from './assistant.service';

@ApiTags('assistant')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('assistant')
export class AssistantController {
  constructor(private readonly assistantService: AssistantService) {}

  @Post('chat')
  chat(@CurrentUser() user: AuthUser, @Body() dto: AssistantChatDto) {
    return this.assistantService.chat(user.userId, dto.message);
  }

  @Post('breakdown')
  breakdown(@CurrentUser() user: AuthUser, @Body() dto: AssistantBreakdownDto) {
    return this.assistantService.breakdown(user.userId, dto.taskId);
  }
}
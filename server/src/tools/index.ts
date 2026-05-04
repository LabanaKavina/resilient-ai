/**
 * Browser automation tools for the Resilient Automation Agent
 * 
 * This module exports all available browser automation tools that can be
 * executed by the Agent Controller during task execution.
 */

export { loginTool, type LoginToolParams } from './loginTool';
export { searchTool, type SearchToolParams } from './searchTool';
export { clickTool, type ClickToolParams } from './clickTool';
export { closePopupTool, type ClosePopupToolParams } from './closePopupTool';
export { detectSessionTimeout, type DetectSessionTimeoutParams } from './detectSessionTimeout';

// Re-export common ToolResult type
export type { ToolResult } from './loginTool';

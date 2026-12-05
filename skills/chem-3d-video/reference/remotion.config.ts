import { Config } from '@remotion/cli/config';

Config.setVideoImageFormat('jpeg');
Config.setJpegQuality(96);
Config.setPixelFormat('yuv420p');
Config.setCodec('h264');
Config.setCrf(17);
Config.setConcurrency(4);
Config.setChromiumDisableWebSecurity(true);
Config.setDelayRenderTimeoutInMilliseconds(120000);

// 1080p横屏，无需缩放
Config.setOverwriteOutput(true);
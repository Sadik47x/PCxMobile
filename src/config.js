import fs from 'node:fs';
import path from 'node:path';

export class AppConfig {
  constructor(rootDir) {
    this.storageDir = path.join(rootDir, 'storage');
    this.configPath = path.join(this.storageDir, 'config.json');
    this.data = {
      autoExpireMode: 'off', // 'off' | 'after_download' | '1h'
      approvalRequired: true,
    };
  }

  async load() {
    await fs.promises.mkdir(this.storageDir, { recursive: true });
    try {
      const raw = await fs.promises.readFile(this.configPath, 'utf8');
      const parsed = JSON.parse(raw);
      if (['off', 'after_download', '1h'].includes(parsed.autoExpireMode)) {
        this.data.autoExpireMode = parsed.autoExpireMode;
      }
      if (typeof parsed.approvalRequired === 'boolean') {
        this.data.approvalRequired = parsed.approvalRequired;
      }
    } catch {
      await this.save();
    }
    return this.data;
  }

  async save() {
    await fs.promises.mkdir(this.storageDir, { recursive: true });
    await fs.promises.writeFile(this.configPath, JSON.stringify(this.data, null, 2), 'utf8');
  }

  async update(partial) {
    if (['off', 'after_download', '1h'].includes(partial.autoExpireMode)) {
      this.data.autoExpireMode = partial.autoExpireMode;
    }
    if (typeof partial.approvalRequired === 'boolean') {
      this.data.approvalRequired = partial.approvalRequired;
    }
    await this.save();
    return this.data;
  }
}

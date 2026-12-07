import { ChangeDetectionStrategy, Component, inject, input, output } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { MatSnackBar } from '@angular/material/snack-bar';
import { DeviceDetectorService, OS } from 'ngx-device-detector';
import { NgxFileDropEntry, NgxFileDropModule } from 'ngx-file-drop';
import { ChecklistFile } from '../../../../gen/ts/checklist';
import { getFileExtension } from '../../../model/formats/abstract-format';
import { FORMAT_REGISTRY, parseChecklistFile } from '../../../model/formats/format-registry';

@Component({
  selector: 'checklist-file-upload',
  imports: [MatIconModule, NgxFileDropModule],
  templateUrl: './file-upload.component.html',
  styleUrl: './file-upload.component.scss',
  changeDetection: ChangeDetectionStrategy.Eager,
})
export class ChecklistFileUploadComponent {
  protected readonly _deviceService = inject(DeviceDetectorService);
  readonly fileUploaded = output<ChecklistFile>();
  /** When set, drag-and-drop rejects every other extension. Unset accepts every registered format. */
  readonly acceptExtensions = input<string | undefined>(undefined);

  constructor(private readonly _snackBar: MatSnackBar) {}

  protected _acceptExtensions(): string {
    const listed = this.acceptExtensions() ?? FORMAT_REGISTRY.getSupportedInputExtensions();
    // Browsers on iOS ignore extensions, and if `accept` is not restricted, display a dialog asking to make a shot,
    // select one from the camera roll or upload a file. Specifying at least one (apparently arbitrary) MIME type
    // causes Safari to directly show an unrestricted file picker instead.
    return listed + (this._deviceService.deviceInfo().os === OS.IOS ? ', application/octet-stream' : '');
  }

  async onDropped(files: NgxFileDropEntry[]) {
    const parsedFiles: Promise<void>[] = files
      .map(async (entry: NgxFileDropEntry): Promise<File> => {
        const fsEntry = entry.fileEntry as FileSystemFileEntry;

        return new Promise((resolve, reject) => {
          fsEntry.file(resolve, reject);
        });
      })
      .map(async (filePromise: Promise<File>): Promise<void> =>
        filePromise
          .then(async (file: File): Promise<void> => {
            if (!this._extensionAllowed(file.name)) {
              this._snackBar.open('Use a .gplt or .fmd file. Other formats are linked from the Credits page.', '');
              return;
            }
            const checklistFile = await parseChecklistFile(file);
            this.fileUploaded.emit(checklistFile);
          })
          .catch((reason: unknown) => {
            console.error('Failed to parse file: ', reason instanceof AggregateError ? reason.errors : reason);
            this._snackBar.open(`Failed to parse uploaded file.`, '');
          }),
      );
    return Promise.all(parsedFiles);
  }

  private _extensionAllowed(fileName: string): boolean {
    const accept = this.acceptExtensions();
    if (accept === undefined) {
      return true;
    }
    const extension = getFileExtension(fileName);
    return accept
      .split(',')
      .map((part) => part.trim().toLowerCase())
      .includes(extension);
  }
}

import { ChangeDetectionStrategy, Component, computed, inject, signal, Signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { Router, ROUTER_OUTLET_DATA, RouterLink } from '@angular/router';
import { saveAs } from 'file-saver';
import { ChecklistFile, ChecklistFileMetadata } from '../../../gen/ts/checklist';
import { getFileExtension } from '../../model/formats/abstract-format';
import { buildConversionPlan, ConversionDirection, ConversionPlan } from '../../model/formats/conversion-plan';
import { FormatError } from '../../model/formats/error';
import { FormatId } from '../../model/formats/format-id';
import { parseChecklistFile, serializeChecklistFile } from '../../model/formats/format-registry';
import { ChecklistStorage } from '../../model/storage/checklist-storage';
import { DriveSyncState, GoogleDriveStorage } from '../../model/storage/gdrive';
import { NavData } from '../nav/nav-data';

@Component({
  selector: 'app-convert',
  imports: [RouterLink],
  templateUrl: './convert.component.html',
  styleUrl: './convert.component.scss',
  changeDetection: ChangeDetectionStrategy.Eager,
})
export class ConvertComponent {
  private readonly _router = inject(Router);
  private readonly _store = inject(ChecklistStorage);
  private readonly _gdriveState = toSignal(inject(GoogleDriveStorage).getState());
  private readonly _navData = inject<Signal<NavData>>(ROUTER_OUTLET_DATA);
  private readonly _source = signal<ChecklistFile | undefined>(undefined);

  private readonly _direction = signal<ConversionDirection>('to-foreflight');
  readonly loadedName = signal<string | undefined>(undefined);
  readonly plan = signal<ConversionPlan | undefined>(undefined);
  readonly errorMessage = signal<string | undefined>(undefined);
  readonly busy = signal(false);
  readonly dragOver = signal(false);

  readonly outputLabel = computed(() =>
    this._direction() === 'to-foreflight' ? 'ForeFlight .fmd' : 'Garmin Pilot .gplt',
  );
  readonly routeSentence = computed(() =>
    this._direction() === 'to-foreflight' ? 'Garmin Pilot file to ForeFlight.' : 'ForeFlight file to Garmin Pilot.',
  );
  readonly showStorageWarning = computed(() => this._gdriveState() === DriveSyncState.DISCONNECTED);

  constructor() {
    this._navData().routeTitle.set(undefined);
    this._navData().fileName.set(undefined);
  }

  onDragOver(event: DragEvent): void {
    event.preventDefault();
    this.dragOver.set(true);
  }

  onDragLeave(event: DragEvent): void {
    event.preventDefault();
    this.dragOver.set(false);
  }

  onDrop(event: DragEvent): void {
    event.preventDefault();
    this.dragOver.set(false);
    const file = event.dataTransfer?.files.item(0);
    if (file) {
      void this._readFile(file);
    }
  }

  onFileInput(event: Event): void {
    const input = event.target;
    if (!(input instanceof HTMLInputElement)) {
      return;
    }
    const file = input.files?.item(0);
    input.value = '';
    if (file) {
      void this._readFile(file);
    }
  }

  async download(): Promise<void> {
    const plan = this.plan();
    if (!plan) {
      return;
    }
    this.busy.set(true);
    this.errorMessage.set(undefined);
    try {
      const output = await serializeChecklistFile(plan.file, this._targetFormat());
      saveAs(output, output.name);
    } catch (error: unknown) {
      this.errorMessage.set(error instanceof Error ? error.message : 'Could not write the converted file.');
    } finally {
      this.busy.set(false);
    }
  }

  async review(): Promise<void> {
    const plan = this.plan();
    if (!plan?.file.metadata?.name) {
      return;
    }
    this.busy.set(true);
    this.errorMessage.set(undefined);
    try {
      await this._store.saveChecklistFile(plan.file);
      await this._router.navigate(['/checklists'], { fragment: plan.file.metadata.name });
    } catch (error: unknown) {
      this.errorMessage.set(error instanceof Error ? error.message : 'Could not open the editor.');
      this.busy.set(false);
    }
  }

  private async _readFile(file: File): Promise<void> {
    const extension = getFileExtension(file.name);
    if (extension !== '.gplt' && extension !== '.fmd') {
      this.errorMessage.set('Use a .gplt or .fmd file.');
      return;
    }

    this._direction.set(extension === '.gplt' ? 'to-foreflight' : 'to-garmin-pilot');
    this.busy.set(true);
    this.errorMessage.set(undefined);
    this.loadedName.set(file.name);

    try {
      const parsed = await parseChecklistFile(file);
      const fallbackName = file.name.replace(/\.[^.]+$/, '');
      if (!parsed.metadata) {
        parsed.metadata = ChecklistFileMetadata.create({ name: fallbackName });
      } else if (!parsed.metadata.name) {
        parsed.metadata.name = fallbackName;
      }
      this._source.set(parsed);
      this._refreshPlan();
    } catch (error: unknown) {
      this._source.set(undefined);
      this.plan.set(undefined);
      this.errorMessage.set(
        error instanceof FormatError || error instanceof Error ? error.message : 'Could not read that file.',
      );
    } finally {
      this.busy.set(false);
    }
  }

  private _refreshPlan(): void {
    const source = this._source();
    if (!source) {
      this.plan.set(undefined);
      return;
    }
    this.plan.set(buildConversionPlan(source, this._direction()));
  }

  private _targetFormat(): FormatId {
    return this._direction() === 'to-foreflight' ? FormatId.FOREFLIGHT : FormatId.GARMIN_PILOT;
  }
}

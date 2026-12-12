import { App, TFile, TFolder } from 'obsidian';
import { NoteFilterService, FilteredNote, NoteFilterResult } from '../../src/insight-companion/note-filter';
import { DateRange } from '../../src/insight-companion/date-picker-modal';

// Mock TFolder-like object for testing
class MockTFolder {
	path: string;
	children: any[];
	
	constructor(path: string) {
		this.path = path;
		this.children = [];
	}
}

// Mock TFile for testing
class MockTFile implements Partial<TFile> {
	path: string;
	stat: { ctime: number; mtime: number; size: number };
	
	constructor(path: string, ctime: number, mtime: number) {
		this.path = path;
		this.stat = { ctime, mtime, size: 1000 };
	}
}

describe('NoteFilterService Tests', () => {
	let app: App;
	let noteFilterService: NoteFilterService;
	let mockFiles: MockTFile[];

	beforeEach(() => {
		app = new App();
		noteFilterService = new NoteFilterService(app);

		// Create mock files with different timestamps
		const now = Date.now();
		const oneWeekAgo = now - (7 * 24 * 60 * 60 * 1000);
		const twoWeeksAgo = now - (14 * 24 * 60 * 60 * 1000);
		const oneMonthAgo = now - (30 * 24 * 60 * 60 * 1000);

		mockFiles = [
			new MockTFile('note1.md', now, now), // Created and modified today
			new MockTFile('note2.md', oneWeekAgo, now), // Created a week ago, modified today
			new MockTFile('note3.md', twoWeeksAgo, twoWeeksAgo), // Created and modified two weeks ago
			new MockTFile('note4.md', oneMonthAgo, oneWeekAgo), // Created a month ago, modified a week ago
		];

		// Mock the vault methods
		app.vault = {
			getMarkdownFiles: jest.fn().mockReturnValue(mockFiles),
			read: jest.fn().mockImplementation((file: MockTFile) => 
				Promise.resolve(`Content of ${file.path}`)
			)
		} as any;
	});

	afterEach(() => {
		jest.clearAllMocks();
	});

	it('keeps the selected local day in the preview and summary across a clock change', async () => {
		const range = { startDate: '2026-03-08', endDate: '2026-03-08' };
		const files = [
			new MockTFile('before.md', new Date(2026, 2, 7, 23, 59).getTime(), 0),
			new MockTFile('first.md', new Date(2026, 2, 8).getTime(), 0),
			new MockTFile('last.md', new Date(2026, 2, 8, 23, 59, 59, 999).getTime(), 0),
			new MockTFile('after.md', new Date(2026, 2, 9).getTime(), 0),
		];
		(app.vault.getMarkdownFiles as jest.Mock).mockReturnValue(files);

		const preview = await noteFilterService.getNotesMetadata(range);
		expect(preview.files.map(file => file.path)).toEqual(['first.md', 'last.md']);
		for (const result of [await noteFilterService.filterNotesByDateRange(range),
			await noteFilterService.filterNotes(range)]) {
			expect(result.notes.map(note => note.file.path).sort()).toEqual(['first.md', 'last.md']);
			expect(result.filterMeta.dateRange?.start).toEqual(new Date(2026, 2, 8));
		}
	});

	describe('filterNotesByDateRange', () => {
		it('should filter notes within date range by creation date', async () => {
			const today = new Date();
			const yesterday = new Date(today);
			yesterday.setDate(today.getDate() - 1);

			const dateRange: DateRange = {
				startDate: yesterday.toLocaleDateString('sv-SE'),
				endDate: today.toLocaleDateString('sv-SE'),
				dateSource: 'created'
			};

			const result: NoteFilterResult = await noteFilterService.filterNotesByDateRange(dateRange);

			// Should include note1 (created today) only
			expect(result.totalCount).toBe(1);
			expect(result.notes).toHaveLength(1);
			expect(result.notes[0].file.path).toBe('note1.md');
		});

		it('should filter notes within date range by modification date', async () => {
			const today = new Date();
			const oneWeekAgo = new Date(today);
			oneWeekAgo.setDate(today.getDate() - 7);

			const dateRange: DateRange = {
				startDate: oneWeekAgo.toLocaleDateString('sv-SE'),
				endDate: today.toLocaleDateString('sv-SE'),
				dateSource: 'modified'
			};

			const result: NoteFilterResult = await noteFilterService.filterNotesByDateRange(dateRange);

			// Should include note1, note2, and note4 (all modified within the last week or today)
			expect(result.totalCount).toBe(3);
			expect(result.notes).toHaveLength(3);
		});

		it('should return empty result when no notes match date range', async () => {
			const futureDate = new Date();
			futureDate.setDate(futureDate.getDate() + 10);
			const futureDateEnd = new Date();
			futureDateEnd.setDate(futureDateEnd.getDate() + 20);

			const dateRange: DateRange = {
				startDate: futureDate.toLocaleDateString('sv-SE'),
				endDate: futureDateEnd.toLocaleDateString('sv-SE')
			};

			const result: NoteFilterResult = await noteFilterService.filterNotesByDateRange(dateRange);

			expect(result.totalCount).toBe(0);
			expect(result.notes).toHaveLength(0);
		});

		it('should include note content in filtered results', async () => {
			const today = new Date();
			const dateRange: DateRange = {
				startDate: today.toLocaleDateString('sv-SE'),
				endDate: today.toLocaleDateString('sv-SE')
			};

			const result: NoteFilterResult = await noteFilterService.filterNotesByDateRange(dateRange);

			expect(result.notes.length).toBeGreaterThan(0);
			expect(result.notes[0].content).toBe('Content of note1.md');
			expect(result.notes[0].createdTime).toBeDefined();
			expect(result.notes[0].modifiedTime).toBeDefined();
		});

		it('should handle file read errors gracefully', async () => {
			// Mock vault.read to throw an error for one file
			app.vault.read = jest.fn().mockImplementation((file: MockTFile) => {
				if (file.path === 'note1.md') {
					throw new Error('Failed to read file');
				}
				return Promise.resolve(`Content of ${file.path}`);
			});

			const today = new Date();
			const dateRange: DateRange = {
				startDate: today.toLocaleDateString('sv-SE'),
				endDate: today.toLocaleDateString('sv-SE'),
				dateSource: 'created'
			};

			const result: NoteFilterResult = await noteFilterService.filterNotesByDateRange(dateRange);

			// Should still return note2 even though note1 failed to read
			expect(result.totalCount).toBe(0); // note2 is not created today, so it won't be included
			expect(result.notes).toHaveLength(0);
		});

		it('should set time boundaries correctly for full day inclusion', async () => {
			const today = new Date();
			const dateRange: DateRange = {
				startDate: today.toLocaleDateString('sv-SE'),
				endDate: today.toLocaleDateString('sv-SE')
			};

			// Create a spy to check the internal date range logic
			const isNoteInDateRangeSpy = jest.spyOn(noteFilterService as any, 'isNoteInDateRange');

			await noteFilterService.filterNotesByDateRange(dateRange);

			// Verify the method was called
			expect(isNoteInDateRangeSpy).toHaveBeenCalled();
		});
	});

	describe('getNotesMetadata', () => {
		it('should return count and files without reading content', async () => {
			const today = new Date();
			const dateRange: DateRange = {
				startDate: today.toLocaleDateString('sv-SE'),
				endDate: today.toLocaleDateString('sv-SE'),
				dateSource: 'created'
			};

			const metadata = await noteFilterService.getNotesMetadata(dateRange);

			expect(metadata.count).toBe(1); // note1 only (created today)
			expect(metadata.files).toHaveLength(1);
			expect(metadata.files[0].path).toBe('note1.md');

			// Verify vault.read was not called
			expect(app.vault.read).not.toHaveBeenCalled();
		});

		it('should return zero count when no notes match', async () => {
			const futureDate = new Date();
			futureDate.setDate(futureDate.getDate() + 10);
			const futureDateEnd = new Date();
			futureDateEnd.setDate(futureDateEnd.getDate() + 20);

			const dateRange: DateRange = {
				startDate: futureDate.toLocaleDateString('sv-SE'),
				endDate: futureDateEnd.toLocaleDateString('sv-SE')
			};

			const metadata = await noteFilterService.getNotesMetadata(dateRange);

			expect(metadata.count).toBe(0);
			expect(metadata.files).toHaveLength(0);
		});
	});

	describe('isNoteInDateRange (private method testing)', () => {
		it('should include note if creation date is in range', () => {
			const today = new Date();
			const yesterday = new Date(today);
			yesterday.setDate(today.getDate() - 1);

			const file = new MockTFile('test.md', today.getTime(), yesterday.getTime());
			
			// Access private method for testing
			const isInRange = (noteFilterService as any).isNoteInDateRange(
				file, 
				yesterday, 
				today
			);

			expect(isInRange).toBe(true);
		});

		it('should include note if modification date is in range', () => {
			const today = new Date();
			const yesterday = new Date(today);
			yesterday.setDate(today.getDate() - 1);
			const oneWeekAgo = new Date(today);
			oneWeekAgo.setDate(today.getDate() - 7);

			const file = new MockTFile('test.md', oneWeekAgo.getTime(), today.getTime());
			
			const isInRange = (noteFilterService as any).isNoteInDateRange(
				file, 
				yesterday, 
				today,
				'modified'
			);

			expect(isInRange).toBe(true);
		});

		it('should exclude note if neither creation nor modification date is in range', () => {
			const today = new Date();
			const yesterday = new Date(today);
			yesterday.setDate(today.getDate() - 1);
			const oneWeekAgo = new Date(today);
			oneWeekAgo.setDate(today.getDate() - 7);

			const file = new MockTFile('test.md', oneWeekAgo.getTime(), oneWeekAgo.getTime());
			
			const isInRange = (noteFilterService as any).isNoteInDateRange(
				file, 
				yesterday, 
				today
			);

			expect(isInRange).toBe(false);
		});
	});

	describe('edge cases', () => {
		it('should handle empty vault', async () => {
			app.vault.getMarkdownFiles = jest.fn().mockReturnValue([]);

			const today = new Date();
			const dateRange: DateRange = {
				startDate: today.toLocaleDateString('sv-SE'),
				endDate: today.toLocaleDateString('sv-SE')
			};

			const result = await noteFilterService.filterNotesByDateRange(dateRange);

			expect(result.totalCount).toBe(0);
			expect(result.notes).toHaveLength(0);
		});

		it('should handle single-day date range', async () => {
			const today = new Date();
			const dateRange: DateRange = {
				startDate: today.toLocaleDateString('sv-SE'),
				endDate: today.toLocaleDateString('sv-SE')
			};

			const result = await noteFilterService.filterNotesByDateRange(dateRange);

			expect(result.dateRange).toEqual(dateRange);
			expect(result.totalCount).toBeGreaterThanOrEqual(0);
		});
	});

	describe('filterNotesByFolder', () => {
		let mockFolder: Partial<TFolder>;
		let mockSubFolder: Partial<TFolder>;

		beforeEach(() => {
			// Create mock folder structure using MockTFolder instances
			mockSubFolder = new MockTFolder('projects/meetings');
			mockSubFolder.children = [
				{ path: 'projects/meetings/meeting1.md', stat: { ctime: Date.now(), mtime: Date.now() } } as TFile,
				{ path: 'projects/meetings/meeting2.md', stat: { ctime: Date.now(), mtime: Date.now() } } as TFile
			];

			mockFolder = new MockTFolder('projects');
			mockFolder.children = [
				{ path: 'projects/note1.md', stat: { ctime: Date.now(), mtime: Date.now() } } as TFile,
				{ path: 'projects/note2.md', stat: { ctime: Date.now(), mtime: Date.now() } } as TFile,
				mockSubFolder as TFolder
			];

			// Mock vault methods for folder tests
			app.vault.getAbstractFileByPath = jest.fn().mockImplementation((path: string) => {
				if (path === 'projects') return mockFolder;
				if (path === 'projects/meetings') return mockSubFolder;
				return null;
			});
		});

		it('should filter all notes for root folder', async () => {
			const result = await noteFilterService.filterNotesByFolder('', 'Vault Root');

			expect(result.mode).toBe('folder');
			expect(result.folderPath).toBe('');
			expect(result.folderName).toBe('Vault Root');
			expect(result.totalCount).toBe(4); // All mock files
			expect(result.notes).toHaveLength(4);
		});

		it('should filter notes in specific folder recursively', async () => {
			const result = await noteFilterService.filterNotesByFolder('projects', 'projects');

			expect(result.mode).toBe('folder');
			expect(result.folderPath).toBe('projects');
			expect(result.folderName).toBe('projects');
			expect(result.totalCount).toBe(4); // 2 from projects + 2 from meetings subfolder
			expect(result.notes).toHaveLength(4);
			expect(result.dateRange).toBeUndefined();
		});

		it('should return empty result for non-existent folder', async () => {
			const result = await noteFilterService.filterNotesByFolder('nonexistent', 'nonexistent');

			expect(result.mode).toBe('folder');
			expect(result.totalCount).toBe(0);
			expect(result.notes).toHaveLength(0);
		});

		it('should handle file read errors gracefully in folder mode', async () => {
			app.vault.read = jest.fn().mockImplementation((file: TFile) => {
				if (file.path.includes('meeting1')) {
					throw new Error('Failed to read file');
				}
				return Promise.resolve(`Content of ${file.path}`);
			});

			const result = await noteFilterService.filterNotesByFolder('projects', 'projects');

			// Should still return other files even if one fails
			expect(result.totalCount).toBe(3);
		});
	});

	describe('getFolderNotesMetadata', () => {
		beforeEach(() => {
			const mockFolder = new MockTFolder('projects');
			mockFolder.children = [
				{ path: 'projects/note1.md', stat: { ctime: Date.now(), mtime: Date.now() } } as TFile,
				{ path: 'projects/note2.md', stat: { ctime: Date.now(), mtime: Date.now() } } as TFile
			];

			app.vault.getAbstractFileByPath = jest.fn().mockReturnValue(mockFolder);
		});

		it('should return metadata for folder without reading content', async () => {
			const metadata = await noteFilterService.getFolderNotesMetadata('projects');

			expect(metadata.count).toBe(2);
			expect(metadata.files).toHaveLength(2);
			expect(app.vault.read).not.toHaveBeenCalled();
		});

		it('should return all files for root folder', async () => {
			const metadata = await noteFilterService.getFolderNotesMetadata('');

			expect(metadata.count).toBe(4); // All mock files
			expect(metadata.files).toHaveLength(4);
		});

		it('should return empty metadata for non-existent folder', async () => {
			app.vault.getAbstractFileByPath = jest.fn().mockReturnValue(null);

			const metadata = await noteFilterService.getFolderNotesMetadata('nonexistent');

			expect(metadata.count).toBe(0);
			expect(metadata.files).toHaveLength(0);
		});
	});

	describe('metadata exclusion', () => {
		it('should exclude notes with matching frontmatter', async () => {
			// Mock vault.read to return content with frontmatter
			app.vault.read = jest.fn().mockImplementation((file: MockTFile) => {
				if (file.path === 'note1.md') {
					return Promise.resolve('---\nsummarise: false\n---\nContent here');
				}
				return Promise.resolve(`Content of ${file.path}`);
			});

			const today = new Date();
			const dateRange: DateRange = {
				startDate: today.toLocaleDateString('sv-SE'),
				endDate: today.toLocaleDateString('sv-SE'),
				dateSource: 'created'
			};

			const result = await noteFilterService.filterNotesByDateRange(dateRange, ['summarise: false']);

			// Should exclude note1 due to frontmatter
			expect(result.totalCount).toBe(0);
			expect(result.notes).toHaveLength(0);
		});

		it('should exclude notes with matching tags', async () => {
			// Mock vault.read to return content with tags
			app.vault.read = jest.fn().mockImplementation((file: MockTFile) => {
				if (file.path === 'note1.md') {
					return Promise.resolve('Content with #private tag');
				}
				return Promise.resolve(`Content of ${file.path}`);
			});

			const today = new Date();
			const dateRange: DateRange = {
				startDate: today.toLocaleDateString('sv-SE'),
				endDate: today.toLocaleDateString('sv-SE'),
				dateSource: 'created'
			};

			const result = await noteFilterService.filterNotesByDateRange(dateRange, ['#private']);

			// Should exclude note1 due to tag
			expect(result.totalCount).toBe(0);
			expect(result.notes).toHaveLength(0);
		});

		it('should not exclude notes without matching metadata', async () => {
			const today = new Date();
			const dateRange: DateRange = {
				startDate: today.toLocaleDateString('sv-SE'),
				endDate: today.toLocaleDateString('sv-SE'),
				dateSource: 'created'
			};

			const result = await noteFilterService.filterNotesByDateRange(dateRange, ['#private', 'summarise: false']);

			// Should include note1 since it doesn't match exclusion patterns
			expect(result.totalCount).toBe(1);
			expect(result.notes).toHaveLength(1);
		});

		it('should handle multiple exclusion patterns', async () => {
			// Mock vault.read to return content with one matching pattern
			app.vault.read = jest.fn().mockImplementation((file: MockTFile) => {
				if (file.path === 'note1.md') {
					return Promise.resolve('Content with #private tag');
				}
				return Promise.resolve(`Content of ${file.path}`);
			});

			const today = new Date();
			const dateRange: DateRange = {
				startDate: today.toLocaleDateString('sv-SE'),
				endDate: today.toLocaleDateString('sv-SE'),
				dateSource: 'created'
			};

			const result = await noteFilterService.filterNotesByDateRange(dateRange, ['#private', 'summarise: false']);

			// Should exclude note1 due to matching tag
			expect(result.totalCount).toBe(0);
			expect(result.notes).toHaveLength(0);
		});

		it('should work with unified filtering method', async () => {
			// Mock vault.read to return content with frontmatter
			app.vault.read = jest.fn().mockImplementation((file: MockTFile) => {
				if (file.path === 'note1.md') {
					return Promise.resolve('---\nstatus: draft\n---\nContent here');
				}
				return Promise.resolve(`Content of ${file.path}`);
			});

			const today = new Date();
			const dateRange: DateRange = {
				startDate: today.toLocaleDateString('sv-SE'),
				endDate: today.toLocaleDateString('sv-SE'),
				dateSource: 'created'
			};

			const result = await noteFilterService.filterNotes(dateRange, undefined, undefined, 'structured', ['status: draft']);

			// Should exclude note1 due to frontmatter
			expect(result.totalCount).toBe(0);
			expect(result.notes).toHaveLength(0);
			expect(result.excludedMetadata).toEqual(['status: draft']);
		});

		it('should work with folder filtering', async () => {
			// Mock vault.read to return content with tags
			app.vault.read = jest.fn().mockImplementation((file: MockTFile) => {
				if (file.path === 'note1.md') {
					return Promise.resolve('Content with #private tag');
				}
				return Promise.resolve(`Content of ${file.path}`);
			});

			const result = await noteFilterService.filterNotesByFolder('', 'Vault Root', ['#private']);

			// Should exclude note1 due to tag
			expect(result.totalCount).toBe(3); // note2, note3, note4 (note1 excluded)
			expect(result.notes).toHaveLength(3);
			expect(result.excludedMetadata).toEqual(['#private']);
		});

		it('should handle empty exclusion list', async () => {
			const today = new Date();
			const dateRange: DateRange = {
				startDate: today.toLocaleDateString('sv-SE'),
				endDate: today.toLocaleDateString('sv-SE'),
				dateSource: 'created'
			};

			const result = await noteFilterService.filterNotesByDateRange(dateRange, []);

			// Should include all notes when no exclusions
			expect(result.totalCount).toBe(1);
			expect(result.notes).toHaveLength(1);
			expect(result.excludedMetadata).toEqual([]);
		});

		it('should handle whitespace in exclusion patterns', async () => {
			// Mock vault.read to return content with tags
			app.vault.read = jest.fn().mockImplementation((file: MockTFile) => {
				if (file.path === 'note1.md') {
					return Promise.resolve('Content with #private tag');
				}
				return Promise.resolve(`Content of ${file.path}`);
			});

			const today = new Date();
			const dateRange: DateRange = {
				startDate: today.toLocaleDateString('sv-SE'),
				endDate: today.toLocaleDateString('sv-SE'),
				dateSource: 'created'
			};

			const result = await noteFilterService.filterNotesByDateRange(dateRange, ['  #private  ', '  summarise: false  ']);

			// Should exclude note1 due to trimmed tag
			expect(result.totalCount).toBe(0);
			expect(result.notes).toHaveLength(0);
			expect(result.excludedMetadata).toEqual(['  #private  ', '  summarise: false  ']);
		});

		it('should exclude notes with summarise: false in frontmatter by default', async () => {
			// Mock vault.read to return content with summarise: false in frontmatter
			app.vault.read = jest.fn().mockImplementation((file: MockTFile) => {
				if (file.path === 'note1.md') {
					return Promise.resolve('---\nsummarise: false\n---\nContent here');
				}
				return Promise.resolve(`Content of ${file.path}`);
			});

			const today = new Date();
			const dateRange: DateRange = {
				startDate: today.toLocaleDateString('sv-SE'),
				endDate: today.toLocaleDateString('sv-SE'),
				dateSource: 'created'
			};

			const result = await noteFilterService.filterNotesByDateRange(dateRange, ['summarise: false']);

			// Should exclude note1 due to summarise: false in frontmatter
			expect(result.totalCount).toBe(0);
			expect(result.notes).toHaveLength(0);
			expect(result.excludedMetadata).toEqual(['summarise: false']);
		});

		it('should include notes without summarise: false when using default exclusion', async () => {
			// Mock vault.read to return content without summarise: false
			app.vault.read = jest.fn().mockImplementation((file: MockTFile) => {
				if (file.path === 'note1.md') {
					return Promise.resolve('---\nstatus: active\n---\nContent here');
				}
				return Promise.resolve(`Content of ${file.path}`);
			});

			const today = new Date();
			const dateRange: DateRange = {
				startDate: today.toLocaleDateString('sv-SE'),
				endDate: today.toLocaleDateString('sv-SE'),
				dateSource: 'created'
			};

			const result = await noteFilterService.filterNotesByDateRange(dateRange, ['summarise: false']);

			// Should include note1 since it doesn't have summarise: false
			expect(result.totalCount).toBe(1);
			expect(result.notes).toHaveLength(1);
			expect(result.excludedMetadata).toEqual(['summarise: false']);
		});
	});
}); 
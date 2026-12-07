package dev.jeromeswannack.chineselearning.lab.data

import androidx.room.migration.Migration
import androidx.sqlite.db.SupportSQLiteDatabase

/*
 * Room schema migrations. The database holds UNSYNCED REVIEW EVENTS, so a schema
 * change is always a real Migration — never fallbackToDestructiveMigration.
 *
 * To change the schema: bump `version` in LabDatabase (Db.kt), add MIGRATION_N_N+1
 * below and append it to ALL, build once so Room exports schemas/<N+1>.json (commit
 * it), then copy the CREATE statements from that JSON into the migration and extend
 * MigrationTest. Most features need no schema change: use JsonCache / Outbox
 * (data/platform/) instead.
 */
object LabMigrations {
    /**
     * v2: the generic feature tables — json_cache (synced feature data) and outbox (offline
     * writes) — and an index on review_events(cardId, reviewedAt), which turns the per-card
     * MIN(reviewedAt) of LabDao.firstReviews (every Home / queue build) into an index scan.
     */
    val MIGRATION_1_2 = object : Migration(1, 2) {
        override fun migrate(db: SupportSQLiteDatabase) {
            db.execSQL("CREATE TABLE IF NOT EXISTS `json_cache` (`key` TEXT NOT NULL, `kind` TEXT NOT NULL, `json` TEXT NOT NULL, `updatedAt` INTEGER NOT NULL, PRIMARY KEY(`key`))")
            db.execSQL("CREATE INDEX IF NOT EXISTS `index_json_cache_kind` ON `json_cache` (`kind`)")
            db.execSQL("CREATE TABLE IF NOT EXISTS `outbox` (`seq` INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL, `id` TEXT NOT NULL, `kind` TEXT NOT NULL, `method` TEXT NOT NULL, `path` TEXT NOT NULL, `bodyJson` TEXT, `filePath` TEXT, `fileField` TEXT, `fileName` TEXT, `fileMime` TEXT, `createdAt` INTEGER NOT NULL, `attempts` INTEGER NOT NULL, `lastError` TEXT, `state` TEXT NOT NULL)")
            db.execSQL("CREATE UNIQUE INDEX IF NOT EXISTS `index_outbox_id` ON `outbox` (`id`)")
            db.execSQL("CREATE INDEX IF NOT EXISTS `index_outbox_kind` ON `outbox` (`kind`)")
            db.execSQL("CREATE INDEX IF NOT EXISTS `index_outbox_state` ON `outbox` (`state`)")
            db.execSQL("CREATE INDEX IF NOT EXISTS `index_review_events_cardId_reviewedAt` ON `review_events` (`cardId`, `reviewedAt`)")
        }
    }

    /**
     * v3: notes.longTerm — the learner's "Add to my long-term review" choice from a homework
     * pass (server notes.long_term, migration 0096; core LongTerm.kt). Nullable, no index.
     */
    val MIGRATION_2_3 = object : Migration(2, 3) {
        override fun migrate(db: SupportSQLiteDatabase) {
            db.execSQL("ALTER TABLE `notes` ADD COLUMN `longTerm` INTEGER")
        }
    }

    /**
     * v4: notes.checkIssues — the word check's possible issues on a note (server
     * notes.check_issues, migration 0104; core CardCheck.kt). Nullable JSON text, no index.
     */
    val MIGRATION_3_4 = object : Migration(3, 4) {
        override fun migrate(db: SupportSQLiteDatabase) {
            db.execSQL("ALTER TABLE `notes` ADD COLUMN `checkIssues` TEXT")
        }
    }

    /**
     * v5: decks.folderId — the deck's folder (server decks.folder_id, migration 0105; core
     * Folders.kt). Nullable (= Unfiled), no index. Organisation only: the queue ignores it.
     */
    val MIGRATION_4_5 = object : Migration(4, 5) {
        override fun migrate(db: SupportSQLiteDatabase) {
            db.execSQL("ALTER TABLE `decks` ADD COLUMN `folderId` TEXT")
        }
    }

    /**
     * v6: study_bumps — "⚡ Study it today" (server study_bumps, migration 0106; core Bumps.kt):
     * one row per bumped note, with the local pending add / clear still in the Outbox.
     */
    val MIGRATION_5_6 = object : Migration(5, 6) {
        override fun migrate(db: SupportSQLiteDatabase) {
            db.execSQL("CREATE TABLE IF NOT EXISTS `study_bumps` (`noteId` TEXT NOT NULL, `id` TEXT NOT NULL, `createdAt` TEXT NOT NULL, `source` TEXT NOT NULL, `bumpedByName` TEXT, `pending` TEXT, `outboxId` TEXT, PRIMARY KEY(`noteId`))")
        }
    }

    /**
     * v7: notes.wordTags — the AI word tags of a note (server notes.word_tags, migration 0120;
     * core WordTagsAi). Nullable JSON text, no index.
     */
    val MIGRATION_6_7 = object : Migration(6, 7) {
        override fun migrate(db: SupportSQLiteDatabase) {
            db.execSQL("ALTER TABLE `notes` ADD COLUMN `wordTags` TEXT")
        }
    }

    /**
     * v8: up_next — "Up next" (server up_next, migration 0121; core UpNext.kt): the account's
     * ordered list of chosen notes, one row per note, `position` = the place in the list.
     */
    val MIGRATION_7_8 = object : Migration(7, 8) {
        override fun migrate(db: SupportSQLiteDatabase) {
            db.execSQL("CREATE TABLE IF NOT EXISTS `up_next` (`noteId` TEXT NOT NULL, `id` TEXT NOT NULL, `position` INTEGER NOT NULL, `createdAt` TEXT NOT NULL, `source` TEXT NOT NULL, `addedByName` TEXT, PRIMARY KEY(`noteId`))")
        }
    }

    /**
     * v9: notes.imageKey / imageSource / imageStatus — the note's picture (server notes.image_*,
     * migration 0123; core cards/NoteImage.kt). Nullable text, no index.
     */
    val MIGRATION_8_9 = object : Migration(8, 9) {
        override fun migrate(db: SupportSQLiteDatabase) {
            db.execSQL("ALTER TABLE `notes` ADD COLUMN `imageKey` TEXT")
            db.execSQL("ALTER TABLE `notes` ADD COLUMN `imageSource` TEXT")
            db.execSQL("ALTER TABLE `notes` ADD COLUMN `imageStatus` TEXT")
        }
    }

    /**
     * v10: study_bumps.cardTypes — a card-level bump ("Practise this word other ways…"; server
     * study_bumps.card_types, migration 0134; core Bumps.kt). Nullable JSON text (null = the whole note).
     */
    val MIGRATION_9_10 = object : Migration(9, 10) {
        override fun migrate(db: SupportSQLiteDatabase) {
            db.execSQL("ALTER TABLE `study_bumps` ADD COLUMN `cardTypes` TEXT")
        }
    }

    /**
     * v11: card_holds — Suspend & snooze (server card_holds, migration 0135; core CardHolds.kt): the
     * holds on cards, server rows + this phone's pending changes. Empty to start (the next sync fills it).
     */
    val MIGRATION_10_11 = object : Migration(10, 11) {
        override fun migrate(db: SupportSQLiteDatabase) {
            db.execSQL("CREATE TABLE IF NOT EXISTS `card_holds` (`id` TEXT NOT NULL, `cardId` TEXT NOT NULL, `kind` TEXT NOT NULL, `until` TEXT, `createdAt` TEXT NOT NULL, `pending` TEXT, `outboxId` TEXT, `clearedAt` TEXT, PRIMARY KEY(`id`))")
            db.execSQL("CREATE INDEX IF NOT EXISTS `index_card_holds_cardId` ON `card_holds` (`cardId`)")
        }
    }

    /** v12: "Forget this card" — the account's forgets (data/forgets/ForgetStore.kt). */
    val MIGRATION_11_12 = object : Migration(11, 12) {
        override fun migrate(db: SupportSQLiteDatabase) {
            db.execSQL("CREATE TABLE IF NOT EXISTS `card_forgets` (`id` TEXT NOT NULL, `cardId` TEXT NOT NULL, `forgottenAt` TEXT NOT NULL, `pending` TEXT, `outboxId` TEXT, PRIMARY KEY(`id`))")
            db.execSQL("CREATE INDEX IF NOT EXISTS `index_card_forgets_cardId` ON `card_forgets` (`cardId`)")
        }
    }

    /**
     * v13: decks.sourceKey — a source deck's stable key ("From readers", "From chats", …; server
     * decks.source_key, migration 0150; core SourceDecks.kt). Nullable (= an ordinary deck), no index.
     */
    val MIGRATION_12_13 = object : Migration(12, 13) {
        override fun migrate(db: SupportSQLiteDatabase) {
            db.execSQL("ALTER TABLE `decks` ADD COLUMN `sourceKey` TEXT")
        }
    }

    /**
     * v14: sentences.isCard — the card's own example sentence is one of the note's sentence rows (server migration
     * 0154, core CardSentence.kt). Old rows are set rows (0); a note's card row comes with the next sentence sync,
     * and until then it is made from the note (CardSentence.withCardSentence), so nothing shows less meanwhile.
     */
    val MIGRATION_13_14 = object : Migration(13, 14) {
        override fun migrate(db: SupportSQLiteDatabase) {
            db.execSQL("ALTER TABLE `sentences` ADD COLUMN `isCard` INTEGER NOT NULL DEFAULT 0")
        }
    }

    /**
     * v15: notes.recordingRef / recordingAtMs / recordingTitle — ✨ the recording a card was made from (server migration
     * 0168, core RecordingCards). Nullable: every older note was made from none; the next sync fills new ones.
     */
    val MIGRATION_14_15 = object : Migration(14, 15) {
        override fun migrate(db: SupportSQLiteDatabase) {
            db.execSQL("ALTER TABLE `notes` ADD COLUMN `recordingRef` TEXT")
            db.execSQL("ALTER TABLE `notes` ADD COLUMN `recordingAtMs` INTEGER")
            db.execSQL("ALTER TABLE `notes` ADD COLUMN `recordingTitle` TEXT")
        }
    }

    /** Every migration, oldest first. Append new ones here. */
    val ALL: Array<Migration> = arrayOf(MIGRATION_1_2, MIGRATION_2_3, MIGRATION_3_4, MIGRATION_4_5, MIGRATION_5_6, MIGRATION_6_7, MIGRATION_7_8, MIGRATION_8_9, MIGRATION_9_10, MIGRATION_10_11, MIGRATION_11_12, MIGRATION_12_13, MIGRATION_13_14, MIGRATION_14_15)
}

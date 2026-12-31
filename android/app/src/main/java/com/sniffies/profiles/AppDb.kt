package com.sniffies.profiles

import android.content.Context
import androidx.room.Database
import androidx.room.Room
import androidx.room.RoomDatabase

@Database(entities = [Kv::class], version = 1, exportSchema = false)
abstract class AppDb : RoomDatabase() {

    abstract fun kv(): KvDao

    companion object {
        @Volatile private var instance: AppDb? = null

        fun get(context: Context): AppDb = instance ?: synchronized(this) {
            instance ?: Room.databaseBuilder(
                context.applicationContext,
                AppDb::class.java,
                "snf.db"
            ).build().also { instance = it }
        }
    }
}

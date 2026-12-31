package com.sniffies.profiles

import androidx.room.Dao
import androidx.room.Insert
import androidx.room.OnConflictStrategy
import androidx.room.Query

@Dao
interface KvDao {

    @Query("SELECT v FROM kv WHERE scope = :scope AND k = :key LIMIT 1")
    fun get(scope: String, key: String): String?

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    fun put(row: Kv)

    @Query("DELETE FROM kv WHERE scope = :scope AND k = :key")
    fun delete(scope: String, key: String)

    @Query("SELECT COUNT(*) FROM kv WHERE scope = :scope AND k = :key")
    fun count(scope: String, key: String): Int
}

package com.sniffies.profiles

import androidx.room.ColumnInfo
import androidx.room.Entity

@Entity(tableName = "kv", primaryKeys = ["scope", "k"])
data class Kv(
    @ColumnInfo(name = "scope") val scope: String,
    @ColumnInfo(name = "k") val k: String,
    @ColumnInfo(name = "v") val v: String
)

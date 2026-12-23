package com.jarvis.ai.data.local

import android.content.Context
import androidx.room.Dao
import androidx.room.Database
import androidx.room.Entity
import androidx.room.Index
import androidx.room.Insert
import androidx.room.OnConflictStrategy
import androidx.room.PrimaryKey
import androidx.room.Query
import androidx.room.Room
import androidx.room.RoomDatabase
import com.jarvis.ai.data.model.ChatMessageItem
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.map

@Entity(
    tableName = "messages",
    indices = [Index(value = ["timestamp"])]
)
data class ChatMessageEntity(
    @PrimaryKey val id: String,
    val role: String,
    val text: String,
    val spokenText: String,
    val language: String,
    val source: String,
    val timestamp: Long
) {
    fun toDomain(): ChatMessageItem = ChatMessageItem(
        id = id,
        role = role,
        text = text,
        spokenText = spokenText,
        language = language,
        source = source,
        timestamp = timestamp
    )

    companion object {
        fun fromDomain(item: ChatMessageItem): ChatMessageEntity = ChatMessageEntity(
            id = item.id,
            role = item.role,
            text = item.text,
            spokenText = item.spokenText,
            language = item.language,
            source = item.source,
            timestamp = item.timestamp
        )
    }
}

@Dao
interface ChatMessageDao {
    @Query("SELECT * FROM messages ORDER BY timestamp ASC LIMIT 200")
    fun observeMessages(): Flow<List<ChatMessageEntity>>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun insert(message: ChatMessageEntity)

    @Query("DELETE FROM messages")
    suspend fun clearAll()
}

@Database(
    entities = [ChatMessageEntity::class],
    version = 1,
    exportSchema = false
)
abstract class JarvisDatabase : RoomDatabase() {
    abstract fun chatDao(): ChatMessageDao

    companion object {
        @Volatile
        private var INSTANCE: JarvisDatabase? = null

        fun getInstance(context: Context): JarvisDatabase {
            return INSTANCE ?: synchronized(this) {
                INSTANCE ?: Room.databaseBuilder(
                    context.applicationContext,
                    JarvisDatabase::class.java,
                    "jarvis_database"
                ).build().also { INSTANCE = it }
            }
        }
    }
}

class ChatRepository(private val dao: ChatMessageDao) {
    val messages: Flow<List<ChatMessageItem>> =
        dao.observeMessages().map { list -> list.map { it.toDomain() } }

    suspend fun saveMessage(message: ChatMessageItem) {
        dao.insert(ChatMessageEntity.fromDomain(message))
    }

    suspend fun clearHistory() {
        dao.clearAll()
    }
}

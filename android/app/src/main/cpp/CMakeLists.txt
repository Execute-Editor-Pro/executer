cmake_minimum_required(VERSION 3.22.1)
project(whisper_jni LANGUAGES C CXX)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_POSITION_INDEPENDENT_CODE ON)

# Build options to keep APK small, fast & 100% offline on Android arm64-v8a
set(WHISPER_BUILD_TESTS OFF CACHE BOOL "" FORCE)
set(WHISPER_BUILD_EXAMPLES OFF CACHE BOOL "" FORCE)
set(WHISPER_BUILD_SERVER OFF CACHE BOOL "" FORCE)
set(BUILD_SHARED_LIBS OFF CACHE BOOL "" FORCE)

# Place whisper.cpp source at: android/app/src/main/cpp/whisper.cpp
add_subdirectory(${CMAKE_CURRENT_SOURCE_DIR}/whisper.cpp ${CMAKE_CURRENT_BINARY_DIR}/whisper_build)

add_library(whisper_jni SHARED
    ${CMAKE_CURRENT_SOURCE_DIR}/whisper_jni.cpp
)

target_include_directories(whisper_jni PRIVATE
    ${CMAKE_CURRENT_SOURCE_DIR}/whisper.cpp/include
    ${CMAKE_CURRENT_SOURCE_DIR}/whisper.cpp/ggml/include
)

target_compile_options(whisper_jni PRIVATE
    -O3
    -fvisibility=hidden
    -Wall
)

find_library(log-lib log)
find_library(android-lib android)

target_link_libraries(whisper_jni
    whisper
    ${log-lib}
    ${android-lib}
)
